import 'reflect-metadata';
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { Module, ValidationPipe, type INestApplication } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { WsAdapter } from '@nestjs/platform-ws';
import * as bcrypt from 'bcrypt';
import { WebSocket, type RawData } from 'ws';
import { AuditsController } from '../../src/modules/audits/audits.controller';
import { AuditsService } from '../../src/modules/audits/audits.service';
import { EvaluationEngineService } from '../../src/modules/audits/evidence/evaluation-engine.service';
import { EvidenceService } from '../../src/modules/audits/evidence/evidence.service';
import { PcapController } from '../../src/modules/audits/evidence/pcap.controller';
import { PcapService } from '../../src/modules/audits/evidence/pcap.service';
import { AuthController } from '../../src/modules/auth/auth.controller';
import { AuthService } from '../../src/modules/auth/auth.service';
import { JwtAuthGuard } from '../../src/modules/auth/guards/jwt-auth.guard';
import { JwtStrategy } from '../../src/modules/auth/strategies/jwt.strategy';
import { AuditEventsGateway } from '../../src/modules/events/audit-events.gateway';
import { NodesController } from '../../src/modules/nodes/nodes.controller';
import { NodesService } from '../../src/modules/nodes/nodes.service';
import { TestCasesController } from '../../src/modules/test-cases/test-cases.controller';
import { TestCasesService } from '../../src/modules/test-cases/test-cases.service';
import { TopologyController } from '../../src/modules/topology/topology.controller';
import { TopologyService } from '../../src/modules/topology/topology.service';
import {
  MESSAGE_PUBLISHER,
  type MessagePublisherPort,
} from '../../src/shared/application/ports/message-publisher.port';
import {
  MESSAGE_SUBSCRIBER,
  type MessageHandler,
  type MessageSubscriberPort,
} from '../../src/shared/application/ports/message-subscriber.port';
import { PrismaService } from '../../src/shared/infrastructure/persistence/prisma.service';

interface PublishedMqttMessage {
  topic: string;
  payload: Record<string, unknown>;
}

interface WsFrame {
  event: string;
  data: {
    status?: string;
    executionId?: string;
    errorCode?: string;
    pcapEvidences?: Array<{ id: string; downloadUrl: string; sha256Hash: string }>;
    [key: string]: unknown;
  };
  timestamp: string;
}

function rawWsDataToText(raw: RawData): string {
  if (typeof raw === 'string') {
    return raw;
  }
  if (Buffer.isBuffer(raw)) {
    return raw.toString('utf8');
  }
  if (raw instanceof ArrayBuffer) {
    return Buffer.from(raw).toString('utf8');
  }
  return Buffer.concat(raw).toString('utf8');
}

class InMemoryMqttBus implements MessagePublisherPort, MessageSubscriberPort {
  private readonly subscriptions: Array<{ pattern: string; handler: MessageHandler }> = [];
  readonly publishedMessages: PublishedMqttMessage[] = [];

  subscribe(topicPattern: string, handler: MessageHandler): Promise<void> {
    this.subscriptions.push({ pattern: topicPattern, handler });
    return Promise.resolve();
  }

  unsubscribe(topicPattern: string): Promise<void> {
    const idx = this.subscriptions.findIndex((s) => s.pattern === topicPattern);
    if (idx >= 0) {
      this.subscriptions.splice(idx, 1);
    }
    return Promise.resolve();
  }

  async publish(topic: string, payload: Uint8Array | string): Promise<void> {
    const rawString =
      typeof payload === 'string'
        ? payload
        : Buffer.from(payload.buffer, payload.byteOffset, payload.byteLength).toString('utf8');
    const parsed = JSON.parse(rawString) as Record<string, unknown>;
    this.publishedMessages.push({ topic, payload: parsed });

    const buffer = Buffer.from(rawString, 'utf8');
    for (const sub of this.subscriptions) {
      if (this.matchesTopic(sub.pattern, topic)) {
        await sub.handler(topic, buffer);
      }
    }
  }

  async publishCommand(
    nodeId: string,
    payload: string | Record<string, unknown> | Uint8Array,
  ): Promise<void> {
    const serialized =
      typeof payload === 'string' || payload instanceof Uint8Array
        ? payload
        : JSON.stringify(payload);
    await this.publish(`netguard/nodes/${nodeId}/command`, serialized);
  }

  async emitProbeMessage(topic: string, payload: Record<string, unknown>): Promise<void> {
    const buffer = Buffer.from(JSON.stringify(payload), 'utf8');
    for (const sub of this.subscriptions) {
      if (this.matchesTopic(sub.pattern, topic)) {
        await sub.handler(topic, buffer);
      }
    }
  }

  private matchesTopic(pattern: string, topic: string): boolean {
    const pParts = pattern.split('/');
    const tParts = topic.split('/');
    if (pParts.length !== tParts.length) {
      return false;
    }
    return pParts.every((part, idx) => part === '+' || part === tParts[idx]);
  }
}

interface StoredRecord {
  [key: string]: unknown;
}

class InMemoryPrismaStore {
  readonly users: StoredRecord[] = [];
  readonly segments: StoredRecord[] = [];
  readonly assets: StoredRecord[] = [];
  readonly edges: StoredRecord[] = [];
  readonly nodes: StoredRecord[] = [];
  readonly testCases: StoredRecord[] = [];
  readonly testExecutions: StoredRecord[] = [];
  readonly telemetryEvents: StoredRecord[] = [];
  readonly auditEvidences: StoredRecord[] = [];
  readonly pcapEvidences: StoredRecord[] = [];
  private telemetrySeq = 1;

  constructor(adminPasswordHash: string) {
    this.users.push({
      id: 'user-admin-01',
      username: 'admin',
      passwordHash: adminPasswordHash,
      isActive: true,
      createdAt: new Date(),
    });
    this.segments.push({
      id: 'seg-lan-users',
      name: 'LAN Usuarios',
      cidr: '10.20.40.0/24',
      type: 'LAN',
    });
    this.assets.push({
      id: 'asset-srv-debian',
      name: 'Servidor Debian Lab',
      type: 'SERVER',
      ip: '10.50.20.10',
      segmentId: 'seg-lan-users',
    });
  }

  private hydrateExecution(ex: StoredRecord, include?: StoredRecord): StoredRecord {
    const hydrated: StoredRecord = { ...ex };
    if (include?.testCase) {
      hydrated.testCase = this.testCases.find((tc) => tc.id === ex.testCaseId) ?? null;
    }
    if (include?.node) {
      hydrated.node = this.nodes.find((n) => n.nodeId === ex.nodeId) ?? null;
    }
    if (include?.telemetryEvents) {
      hydrated.telemetryEvents = this.telemetryEvents.filter(
        (t) => t.executionId === ex.executionId,
      );
    }
    if (include?.auditEvidence) {
      hydrated.auditEvidence = this.auditEvidences.filter(
        (e) => e.executionId === ex.executionId,
      );
    }
    if (include?.pcapEvidences) {
      hydrated.pcapEvidences = this.pcapEvidences.filter(
        (p) => p.executionId === ex.executionId,
      );
    }
    return hydrated;
  }

  private hydrateTestCase(tc: StoredRecord, include?: StoredRecord): StoredRecord {
    const hydrated: StoredRecord = { ...tc };
    const execInclude = (include?.executions as StoredRecord | undefined)?.include as
      | StoredRecord
      | undefined;
    if (include?.executions) {
      hydrated.executions = this.testExecutions
        .filter((ex) => ex.testCaseId === tc.id)
        .sort(
          (a, b) =>
            new Date(b.createdAt as Date).getTime() - new Date(a.createdAt as Date).getTime(),
        )
        .map((ex) => this.hydrateExecution(ex, execInclude));
    }
    return hydrated;
  }

  createClient(): Record<string, unknown> {
    const client: Record<string, unknown> = {
      user: {
        findUnique: ({ where }: { where: StoredRecord }) =>
          Promise.resolve(
            this.users.find((u) =>
              where.username !== undefined ? u.username === where.username : u.id === where.id,
            ) ?? null,
          ),
      },
      networkSegment: {
        findUnique: ({ where }: { where: StoredRecord }) =>
          Promise.resolve(this.segments.find((s) => s.id === where.id) ?? null),
        findMany: () => Promise.resolve([...this.segments]),
      },
      networkAsset: {
        findUnique: ({ where }: { where: StoredRecord }) =>
          Promise.resolve(this.assets.find((a) => a.id === where.id) ?? null),
        findMany: ({ where }: { where?: { id?: { in?: string[] } } } = {}) => {
          const ids = where?.id?.in;
          if (Array.isArray(ids)) {
            return Promise.resolve(this.assets.filter((a) => ids.includes(String(a.id))));
          }
          return Promise.resolve([...this.assets]);
        },
      },
      topologyEdge: {
        findMany: () => Promise.resolve([...this.edges]),
      },
      esp32Node: {
        findUnique: ({ where }: { where: StoredRecord }) =>
          Promise.resolve(this.nodes.find((n) => n.nodeId === where.nodeId) ?? null),
        findMany: () => Promise.resolve([...this.nodes]),
        upsert: ({
          where,
          create,
          update,
        }: {
          where: { nodeId: string };
          create: StoredRecord;
          update: StoredRecord;
        }) => {
          const idx = this.nodes.findIndex((n) => n.nodeId === where.nodeId);
          if (idx >= 0) {
            this.nodes[idx] = { ...this.nodes[idx], ...update };
            return Promise.resolve(this.nodes[idx]);
          }
          const created = { ...create };
          this.nodes.push(created);
          return Promise.resolve(created);
        },
        update: ({ where, data }: { where: { nodeId: string }; data: StoredRecord }) => {
          const idx = this.nodes.findIndex((n) => n.nodeId === where.nodeId);
          if (idx < 0) {
            throw new Error(`Node not found: ${where.nodeId}`);
          }
          this.nodes[idx] = { ...this.nodes[idx], ...data };
          return Promise.resolve(this.nodes[idx]);
        },
      },
      testCase: {
        create: ({ data }: { data: StoredRecord }) => {
          const created = {
            id: (data.id as string | undefined) || crypto.randomUUID(),
            createdAt: new Date(),
            ...data,
          };
          this.testCases.push(created);
          return Promise.resolve(created);
        },
        findUnique: ({ where, include }: { where: { id: string }; include?: StoredRecord }) => {
          const found = this.testCases.find((tc) => tc.id === where.id);
          return Promise.resolve(found ? this.hydrateTestCase(found, include) : null);
        },
        findMany: ({ where, include }: { where?: StoredRecord; include?: StoredRecord } = {}) => {
          const matches = this.testCases.filter((tc) => {
            if (where?.auditId && tc.auditId !== where.auditId) return false;
            if (where?.sourceNodeId && tc.sourceNodeId !== where.sourceNodeId) return false;
            if (where?.targetId && tc.targetId !== where.targetId) return false;
            return true;
          });
          return Promise.resolve(matches.map((tc) => this.hydrateTestCase(tc, include)));
        },
      },
      testExecution: {
        create: ({ data }: { data: StoredRecord }) => {
          const now = new Date();
          const created = {
            executionId: (data.executionId as string | undefined) || crypto.randomUUID(),
            createdAt: now,
            updatedAt: now,
            evaluation: null,
            evaluatedAt: null,
            evaluationTelemetryId: null,
            errorCode: null,
            ...data,
          };
          this.testExecutions.push(created);
          return Promise.resolve(created);
        },
        findUnique: ({
          where,
          include,
        }: {
          where: { executionId: string };
          include?: StoredRecord;
        }) => {
          const found = this.testExecutions.find((ex) => ex.executionId === where.executionId);
          return Promise.resolve(found ? this.hydrateExecution(found, include) : null);
        },
        update: ({
          where,
          data,
        }: {
          where: { executionId: string };
          data: StoredRecord;
        }) => {
          const idx = this.testExecutions.findIndex((ex) => ex.executionId === where.executionId);
          if (idx < 0) {
            throw new Error(`Execution not found: ${where.executionId}`);
          }
          this.testExecutions[idx] = { ...this.testExecutions[idx], ...data };
          return Promise.resolve(this.testExecutions[idx]);
        },
        findMany: ({
          where,
          include,
          take,
        }: {
          where?: StoredRecord;
          include?: StoredRecord;
          take?: number;
        } = {}) => {
          const filtered = this.testExecutions
            .map((ex) => this.hydrateExecution(ex, { testCase: true, node: true, ...include }))
            .filter((ex) => {
              if (!where) return true;
              if (where.nodeId && ex.nodeId !== where.nodeId) return false;
              if (where.status && ex.status !== where.status) return false;
              if (where.evaluation && ex.evaluation !== where.evaluation) return false;
              const tcWhere = where.testCase as StoredRecord | undefined;
              const tc = ex.testCase as StoredRecord | null;
              if (tcWhere?.auditId && tc?.auditId !== tcWhere.auditId) return false;
              if (tcWhere?.targetId && tc?.targetId !== tcWhere.targetId) return false;
              const nodeWhere = where.node as StoredRecord | undefined;
              const node = ex.node as StoredRecord | null;
              if (nodeWhere?.nodeType && node?.nodeType !== nodeWhere.nodeType) return false;
              return true;
            })
            .sort(
              (a, b) =>
                new Date(b.createdAt as Date).getTime() - new Date(a.createdAt as Date).getTime(),
            );
          return Promise.resolve(typeof take === 'number' ? filtered.slice(0, take) : filtered);
        },
      },
      telemetryEvent: {
        create: ({ data }: { data: StoredRecord }) => {
          const created = { id: this.telemetrySeq++, createdAt: new Date(), ...data };
          this.telemetryEvents.push(created);
          return Promise.resolve(created);
        },
      },
      auditEvidence: {
        create: ({ data }: { data: StoredRecord }) => {
          const created = {
            id: crypto.randomUUID(),
            createdAt: new Date(),
            ...data,
          };
          this.auditEvidences.push(created);
          return Promise.resolve(created);
        },
        findMany: ({ where }: { where?: { executionId?: { in?: string[] } } } = {}) => {
          const ids = where?.executionId?.in;
          const rows = Array.isArray(ids)
            ? this.auditEvidences.filter((e) => ids.includes(String(e.executionId)))
            : [...this.auditEvidences];
          return Promise.resolve(rows);
        },
      },
      pcapEvidence: {
        findUnique: ({ where }: { where: { id: string } }) =>
          Promise.resolve(this.pcapEvidences.find((p) => p.id === where.id) ?? null),
        findFirst: ({ where }: { where: StoredRecord }) => {
          const orClauses = where.OR as Array<StoredRecord> | undefined;
          if (Array.isArray(orClauses)) {
            const found =
              this.pcapEvidences.find((p) =>
                orClauses.some((clause) =>
                  Object.entries(clause).every(([k, v]) => p[k] === v),
                ),
              ) ?? null;
            return Promise.resolve(found);
          }
          const found =
            this.pcapEvidences.find((p) =>
              Object.entries(where).every(([k, v]) => p[k] === v),
            ) ?? null;
          return Promise.resolve(found);
        },
        findMany: ({ where }: { where?: { executionId?: string } } = {}) => {
          const rows = where?.executionId
            ? this.pcapEvidences.filter((p) => p.executionId === where.executionId)
            : [...this.pcapEvidences];
          return Promise.resolve(rows);
        },
        create: ({ data }: { data: StoredRecord }) => {
          const created = {
            id: crypto.randomUUID(),
            createdAt: new Date(),
            ...data,
          };
          this.pcapEvidences.push(created);
          return Promise.resolve(created);
        },
      },
      $transaction: async (
        arg: Array<Promise<unknown>> | ((tx: unknown) => Promise<unknown>),
      ) => (Array.isArray(arg) ? Promise.all(arg) : arg(client)),
    };
    return client;
  }
}

function buildValidPcapBytes(markerText: string): { buffer: Buffer; sha256: string } {
  const globalHeader = Buffer.alloc(24);
  globalHeader.writeUInt32LE(0xa1b2c3d4, 0);
  globalHeader.writeUInt16LE(2, 4);
  globalHeader.writeUInt16LE(4, 6);
  globalHeader.writeInt32LE(0, 8);
  globalHeader.writeUInt32LE(0, 12);
  globalHeader.writeUInt32LE(65535, 16);
  globalHeader.writeUInt32LE(1, 20);

  const payload = Buffer.from(markerText, 'ascii');
  const pktHeader = Buffer.alloc(16);
  pktHeader.writeUInt32LE(Math.floor(Date.now() / 1000), 0);
  pktHeader.writeUInt32LE(0, 4);
  pktHeader.writeUInt32LE(payload.length, 8);
  pktHeader.writeUInt32LE(payload.length, 12);

  const buffer = Buffer.concat([globalHeader, pktHeader, payload]);
  const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
  return { buffer, sha256 };
}

describe('Integracion E2E Ciclo Completo NG-Edge (BE-08 / HU-042)', () => {
  let app: INestApplication;
  let baseUrl: string;
  let wsUrl: string;
  let tempPcapDir: string;
  let mqttBus: InMemoryMqttBus;
  let jwtToken: string;

  beforeAll(async () => {
    tempPcapDir = fs.mkdtempSync(path.join(os.tmpdir(), 'netguard-be08-e2e-'));
    mqttBus = new InMemoryMqttBus();
    const adminHash = bcrypt.hashSync('AdminNetGuard2026!', 6);
    const prismaStore = new InMemoryPrismaStore(adminHash);
    const fakePrisma = prismaStore.createClient();

    @Module({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          load: [
            () => ({
              NODE_ENV: 'test',
              HOST: '127.0.0.1',
              PORT: 0,
              DATABASE_URL: 'postgresql://unused:unused@127.0.0.1:5432/unused',
              DATABASE_TIMEOUT_MS: 5000,
              NODE_HEARTBEAT_TIMEOUT_MS: 15000,
              NODE_HEARTBEAT_CHECK_INTERVAL_MS: 5000,
              CORS_ORIGINS: '*',
              MQTT_ENABLED: false,
              MQTT_URL: 'mqtts://localhost:8883',
              MQTT_CLIENT_ID: 'netguard-api-e2e',
              JWT_SECRET: 'netguard-be08-e2e-jwt-secret-key-2026!',
              JWT_EXPIRES_IN: '1h',
              PCAP_STORAGE_DIR: tempPcapDir,
            }),
          ],
        }),
        PassportModule.register({ defaultStrategy: 'jwt' }),
        JwtModule.register({
          secret: 'netguard-be08-e2e-jwt-secret-key-2026!',
          signOptions: { expiresIn: '1h' },
        }),
      ],
      controllers: [
        AuthController,
        NodesController,
        TopologyController,
        TestCasesController,
        PcapController,
        AuditsController,
      ],
      providers: [
        AuthService,
        JwtStrategy,
        JwtAuthGuard,
        NodesService,
        TopologyService,
        TestCasesService,
        EvidenceService,
        EvaluationEngineService,
        PcapService,
        AuditsService,
        AuditEventsGateway,
        { provide: PrismaService, useValue: fakePrisma },
        { provide: MESSAGE_PUBLISHER, useValue: mqttBus },
        { provide: MESSAGE_SUBSCRIBER, useValue: mqttBus },
      ],
    })
    class EdgeE2eModule {}

    app = await NestFactory.create(EdgeE2eModule, { logger: false });
    app.useWebSocketAdapter(new WsAdapter(app));
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );

    await app.listen(0, '127.0.0.1');
    const serverUrl = await app.getUrl();
    baseUrl = `${serverUrl}/api/v1`;
    wsUrl = serverUrl.replace(/^http/, 'ws') + '/ws';

    const loginRes = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'admin',
        password: 'AdminNetGuard2026!',
      }),
    });
    expect(loginRes.status).toBe(200);
    const loginBody = (await loginRes.json()) as { access_token: string };
    jwtToken = loginBody.access_token;
    expect(jwtToken).toBeTruthy();
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
    if (tempPcapDir && fs.existsSync(tempPcapDir)) {
      fs.rmSync(tempPcapDir, { recursive: true, force: true });
    }
  });

  it('ejecuta ciclo integral NG-Edge: registro -> heartbeat -> despacho -> progreso -> PCAP -> telemetria -> historial filtrado -> descarga -> WebSocket', async () => {
    const receivedFrames: WsFrame[] = [];
    const ws = new WebSocket(wsUrl);
    await new Promise<void>((resolve, reject) => {
      ws.once('open', () => resolve());
      ws.once('error', reject);
    });
    ws.on('message', (raw) => {
      receivedFrames.push(JSON.parse(rawWsDataToText(raw)) as WsFrame);
    });

    try {
      // 1. Registrar sonda Orange Pi (NG-Edge)
      const regRes = await fetch(`${baseUrl}/nodes/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nodeId: 'opi-edge-e2e-01',
          nodeType: 'ORANGE_PI',
          architecture: 'arm64',
          firmwareVersion: '2.0.0-edge',
          ipAddress: '10.20.40.88',
          logicalSegment: 'seg-lan-users',
          capabilities: ['TCP_CONNECT', 'TCP_PORT_CHECK', 'LIMITED_RECON', 'DNS_CHECK', 'TLS_CHECK', 'PCAP'],
        }),
      });
      expect(regRes.status).toBe(200);

      // 2. Enviar heartbeat valido de NG-Edge por MQTT
      await mqttBus.emitProbeMessage('netguard/nodes/opi-edge-e2e-01/heartbeat', {
        nodeId: 'opi-edge-e2e-01',
        firmwareVersion: '2.0.0-edge',
        status: 'ACTIVE',
        timestamp: new Date().toISOString(),
        uptimeMs: 120000,
        metrics: {
          cpuUsagePercent: 5.2,
          memoryUsedBytes: 134217728,
          memoryTotalBytes: 1073741824,
          temperatureCelsius: 41.5,
        },
      });

      // 3. Crear caso de auditoria PCAP y despachar ejecucion
      const createRes = await fetch(`${baseUrl}/test-cases`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${jwtToken}`,
        },
        body: JSON.stringify({
          auditId: 'AUDIT-E2E-EDGE-01',
          sourceNodeId: 'opi-edge-e2e-01',
          targetId: 'asset-srv-debian',
          protocol: 'TCP',
          port: 8080,
          vector: 'PCAP',
          expectedResult: 'ALLOWED',
        }),
      });
      expect(createRes.status).toBe(201);
      const testCase = (await createRes.json()) as { id: string };

      const execRes = await fetch(`${baseUrl}/test-cases/${testCase.id}/execute`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${jwtToken}`,
        },
        body: JSON.stringify({
          nodeId: 'opi-edge-e2e-01',
          vector: 'PCAP',
          parameters: {
            timeoutMs: 10000,
            pcapConfig: {
              interface: 'eth0',
              filter: 'tcp and port 8080',
              packetCount: 10,
              snaplen: 1514,
            },
          },
        }),
      });
      expect(execRes.status).toBe(201);
      const dispatched = (await execRes.json()) as { executionId: string; status: string };
      const executionId = dispatched.executionId;
      expect(dispatched.status).toBe('SENT');

      const commandMsg = mqttBus.publishedMessages.find(
        (m) => m.topic === 'netguard/nodes/opi-edge-e2e-01/command',
      );
      expect(commandMsg).toBeDefined();
      expect(commandMsg?.payload.command).toBe('RUN_AUDIT');
      expect(commandMsg?.payload.vector).toBe('PCAP');
      expect(commandMsg?.payload.executionId).toBe(executionId);

      // 4. Reportar estados intermedios RECEIVED -> RUNNING
      await mqttBus.emitProbeMessage('netguard/nodes/opi-edge-e2e-01/result', {
        executionId,
        nodeId: 'opi-edge-e2e-01',
        status: 'RECEIVED',
        vector: 'PCAP',
        timestamp: new Date().toISOString(),
      });
      await mqttBus.emitProbeMessage('netguard/nodes/opi-edge-e2e-01/result', {
        executionId,
        nodeId: 'opi-edge-e2e-01',
        status: 'RUNNING',
        vector: 'PCAP',
        timestamp: new Date().toISOString(),
      });

      // 5. Subir captura binaria .pcap con integridad SHA-256 verificada
      const pcap = buildValidPcapBytes(`BE08-E2E-${executionId}`);
      const form = new FormData();
      form.append('executionId', executionId);
      form.append('nodeId', 'opi-edge-e2e-01');
      form.append('sha256Hash', pcap.sha256);
      form.append('fileName', `${executionId}.pcap`);
      form.append(
        'file',
        new Blob([Uint8Array.from(pcap.buffer)], { type: 'application/vnd.tcpdump.pcap' }),
        `${executionId}.pcap`,
      );

      const uploadRes = await fetch(`${baseUrl}/evidence/pcap`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${jwtToken}` },
        body: form,
      });
      expect(uploadRes.status).toBe(201);
      const uploadBody = (await uploadRes.json()) as { id: string; sha256Hash: string; storagePath: string };
      expect(uploadBody.sha256Hash).toBe(pcap.sha256);

      // 6. Publicar telemetria final PCAP para completar y evaluar ejecucion
      await mqttBus.emitProbeMessage('netguard/nodes/opi-edge-e2e-01/telemetry', {
        executionId,
        nodeId: 'opi-edge-e2e-01',
        targetId: 'asset-srv-debian',
        timestamp: new Date().toISOString(),
        status: 'SUCCESS',
        observedResult: 'ALLOWED',
        durationMs: 145,
        vector: 'PCAP',
        metrics: {
          rttMs: 14,
          pcapEvidence: {
            pcapSha256: pcap.sha256,
            pcapSizeBytes: pcap.buffer.length,
            packetCount: 1,
            storagePath: uploadBody.storagePath,
          },
        },
      });

      // Permitir entrega asincrona de frames WebSocket
      await new Promise((r) => setTimeout(r, 80));

      // 7. Consultar /audits y /audits/history con filtros multicriterio
      const auditsRes = await fetch(
        `${baseUrl}/audits?nodeType=ORANGE_PI&vector=PCAP&verdict=PASS&auditId=AUDIT-E2E-EDGE-01`,
        { headers: { Authorization: `Bearer ${jwtToken}` } },
      );
      expect(auditsRes.status).toBe(200);
      const auditsList = (await auditsRes.json()) as Array<{
        auditId: string;
        nodeTypes?: string[];
        vectors?: string[];
        pcapEvidenceCount?: number;
      }>;
      expect(auditsList).toHaveLength(1);
      expect(auditsList[0].auditId).toBe('AUDIT-E2E-EDGE-01');
      expect(auditsList[0].nodeTypes).toContain('ORANGE_PI');
      expect(auditsList[0].vectors).toContain('PCAP');
      expect(auditsList[0].pcapEvidenceCount).toBe(1);

      const historyRes = await fetch(
        `${baseUrl}/audits/history?nodeType=ORANGE_PI&nodeId=opi-edge-e2e-01&vector=PCAP&verdict=PASS&status=COMPLETED`,
        { headers: { Authorization: `Bearer ${jwtToken}` } },
      );
      expect(historyRes.status).toBe(200);
      const historyList = (await historyRes.json()) as Array<{
        executionId: string;
        vector: string;
        verdict: string;
        nodeMetadata: { architecture: string; nodeType: string };
        pcapEvidences: Array<{ id: string; downloadUrl: string; sha256Hash: string }>;
      }>;
      expect(historyList).toHaveLength(1);
      expect(historyList[0].executionId).toBe(executionId);
      expect(historyList[0].nodeMetadata.architecture).toBe('arm64');
      expect(historyList[0].pcapEvidences[0].downloadUrl).toBe(
        `/api/v1/evidence/pcap/${uploadBody.id}/download`,
      );

      // 8. Descargar artefacto .pcap autenticado y verificar integridad byte a byte
      const downloadUrl = `${baseUrl.replace(/\/api\/v1$/, '')}${historyList[0].pcapEvidences[0].downloadUrl}`;
      const downloadRes = await fetch(downloadUrl, {
        headers: { Authorization: `Bearer ${jwtToken}` },
      });
      expect(downloadRes.status).toBe(200);
      expect(downloadRes.headers.get('x-checksum-sha256')).toBe(pcap.sha256);
      const downloadedBuffer = Buffer.from(await downloadRes.arrayBuffer());
      expect(downloadedBuffer.equals(pcap.buffer)).toBe(true);

      // 9. Verificar secuencia ordenada de eventos WebSocket execution:lifecycle
      const executionLifecycleStatuses = receivedFrames
        .filter(
          (frame) =>
            frame.event === 'execution:lifecycle' && frame.data.executionId === executionId,
        )
        .map((frame) => frame.data.status);

      expect(executionLifecycleStatuses).toEqual([
        'SENT',
        'RECEIVED',
        'RUNNING',
        'COMPLETED',
      ]);

      const completedFrame = receivedFrames.find(
        (frame) =>
          frame.event === 'execution:lifecycle' &&
          frame.data.executionId === executionId &&
          frame.data.status === 'COMPLETED',
      );
      expect(completedFrame?.data.pcapEvidences).toHaveLength(1);
    } finally {
      ws.close();
    }
  });

  it('registra fallo tecnico de sonda por MQTT error y emite transicion a ERROR', async () => {
    const receivedFrames: WsFrame[] = [];
    const ws = new WebSocket(wsUrl);
    await new Promise<void>((resolve, reject) => {
      ws.once('open', () => resolve());
      ws.once('error', reject);
    });
    ws.on('message', (raw) => {
      receivedFrames.push(JSON.parse(rawWsDataToText(raw)) as WsFrame);
    });

    try {
      const createRes = await fetch(`${baseUrl}/test-cases`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${jwtToken}`,
        },
        body: JSON.stringify({
          auditId: 'AUDIT-E2E-EDGE-ERR',
          sourceNodeId: 'opi-edge-e2e-01',
          targetId: 'asset-srv-debian',
          protocol: 'TCP',
          port: 443,
          vector: 'TLS_CHECK',
          expectedResult: 'ALLOWED',
        }),
      });
      expect(createRes.status).toBe(201);
      const testCase = (await createRes.json()) as { id: string };

      const execRes = await fetch(`${baseUrl}/test-cases/${testCase.id}/execute`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${jwtToken}`,
        },
        body: JSON.stringify({
          nodeId: 'opi-edge-e2e-01',
          vector: 'TLS_CHECK',
          port: 443,
          parameters: { timeoutMs: 5000, tlsHostname: 'secure.netguard.local' },
        }),
      });
      expect(execRes.status).toBe(201);
      const { executionId } = (await execRes.json()) as { executionId: string };

      await mqttBus.emitProbeMessage('netguard/nodes/opi-edge-e2e-01/result', {
        executionId,
        nodeId: 'opi-edge-e2e-01',
        status: 'RECEIVED',
        vector: 'TLS_CHECK',
      });

      await mqttBus.emitProbeMessage('netguard/nodes/opi-edge-e2e-01/error', {
        executionId,
        nodeId: 'opi-edge-e2e-01',
        errorCode: 'TLS_HANDSHAKE_ABORTED',
        error: 'Peer closed TCP socket before TLS ServerHello',
        vector: 'TLS_CHECK',
      });

      await new Promise((r) => setTimeout(r, 80));

      const detailRes = await fetch(`${baseUrl}/audits/executions/${executionId}`, {
        headers: { Authorization: `Bearer ${jwtToken}` },
      });
      expect(detailRes.status).toBe(200);
      const detail = (await detailRes.json()) as { status: string; errorCode: string; verdict: string };
      expect(detail.status).toBe('ERROR');
      expect(detail.verdict).toBe('ERROR');
      expect(detail.errorCode).toBe('TLS_HANDSHAKE_ABORTED');

      const statuses = receivedFrames
        .filter(
          (f) => f.event === 'execution:lifecycle' && f.data.executionId === executionId,
        )
        .map((f) => f.data.status);
      expect(statuses).toEqual(['SENT', 'RECEIVED', 'ERROR']);
    } finally {
      ws.close();
    }
  });
});
