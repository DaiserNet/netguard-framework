import { BadRequestException, NotFoundException } from '@nestjs/common';
import { EvidenceService } from '../../src/modules/audits/evidence/evidence.service';
import { EvaluationEngineService } from '../../src/modules/audits/evidence/evaluation-engine.service';
import type { PrismaService } from '../../src/shared/infrastructure/persistence/prisma.service';
import type { MessageSubscriberPort } from '../../src/shared/application/ports/message-subscriber.port';
import type { AuditEventsGateway } from '../../src/modules/events/audit-events.gateway';
import {
  Evaluation,
  ExecutionStatus,
  ExpectedResult,
  NodeStatus,
  NodeType,
  TestVector,
  type Esp32Node,
  type TestCase,
  type TestExecution,
} from '../../src/generated/prisma/client';
import { ObservedResult, TelemetryStatus } from '../../src/modules/audits/evidence/dto/telemetry-payload.dto';

describe('EvidenceService (NE-37 / HU-012, NE-38 / HU-013, NE-39 / HU-014)', () => {
  let service: EvidenceService;
  let evaluator: EvaluationEngineService;
  let mockSubscriber: {
    subscribe: jest.Mock;
  };
  let mockEventsGateway: {
    emitExecutionCompleted: jest.Mock;
    emitExecutionLifecycle: jest.Mock;
  };
  let mockPrisma: {
    testExecution: {
      findUnique: jest.Mock;
      update: jest.Mock;
    };
    telemetryEvent: {
      create: jest.Mock;
    };
    auditEvidence: {
      create: jest.Mock;
      findMany: jest.Mock;
      findFirst: jest.Mock;
    };
    pcapEvidence: {
      findMany: jest.Mock;
    };
    esp32Node: {
      update: jest.Mock;
    };
    $transaction: jest.Mock;
  };

  const sampleNode: Esp32Node = {
    nodeId: 'esp32-001',
    nodeType: NodeType.ESP32,
    capabilities: ['CONNECTIVITY', 'TCP_CONNECT', 'LIMITED_RECON'],
    architecture: 'xtensa',
    firmwareVersion: '1.0.0',
    ip: '192.168.10.15',
    logicalSegment: 'laboratorio-b',
    status: NodeStatus.EXECUTING,
    lastActivityAt: new Date('2026-10-30T12:00:00Z'),
    errorReason: null,
    registeredAt: new Date('2026-10-30T12:00:00Z'),
    createdAt: new Date('2026-10-30T12:00:00Z'),
    updatedAt: new Date('2026-10-30T12:00:00Z'),
  };

  const sampleTestCase: TestCase = {
    id: 'c0a80101-0000-0000-0000-000000000001',
    auditId: 'AUDIT-LAB-001',
    sourceNodeId: 'esp32-001',
    targetId: 'srv-web-01',
    protocol: 'TCP',
    port: 80,
    vector: TestVector.CONNECTIVITY,
    expectedResult: ExpectedResult.ALLOWED,
    createdAt: new Date('2026-10-30T12:00:00Z'),
  };

  const sampleExecution: TestExecution & { testCase: TestCase; node: Esp32Node } = {
    executionId: 'fa58bd8e-a5f2-476a-a1c9-e53fe7e35db4',
    testCaseId: sampleTestCase.id,
    nodeId: 'esp32-001',
    status: ExecutionStatus.SENT,
    evaluation: null,
    evaluatedAt: null,
    evaluationTelemetryId: null,
    sentAt: new Date('2026-10-30T12:01:00Z'),
    errorCode: null,
    createdAt: new Date('2026-10-30T12:00:00Z'),
    updatedAt: new Date('2026-10-30T12:01:00Z'),
    testCase: sampleTestCase,
    node: sampleNode,
  };

  beforeEach(() => {
    evaluator = new EvaluationEngineService();
    mockSubscriber = {
      subscribe: jest.fn().mockResolvedValue(undefined),
    };

    mockPrisma = {
      testExecution: {
        findUnique: jest.fn(),
        update: jest.fn(),
      },
      telemetryEvent: {
        create: jest.fn(),
      },
      auditEvidence: {
        create: jest.fn(),
        findMany: jest.fn(),
        findFirst: jest.fn(),
      },
      pcapEvidence: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      esp32Node: {
        update: jest.fn(),
      },
      $transaction: jest.fn(async (callback: (tx: typeof mockPrisma) => Promise<unknown>) => {
        if (typeof callback === 'function') {
          return callback(mockPrisma);
        }
        throw new Error('Expected interactive transaction');
      }),
    };

    mockEventsGateway = {
      emitExecutionCompleted: jest.fn(),
      emitExecutionLifecycle: jest.fn(),
    };

    service = new EvidenceService(
      mockPrisma as unknown as PrismaService,
      evaluator,
      mockSubscriber as unknown as MessageSubscriberPort,
      mockEventsGateway as unknown as AuditEventsGateway,
    );
  });

  describe('Suscripcion MQTT (onModuleInit)', () => {
    it('debe suscribirse al topico de telemetria al iniciar el modulo', async () => {
      await service.onModuleInit();
      expect(mockSubscriber.subscribe).toHaveBeenCalledWith(
        'netguard/nodes/+/telemetry',
        (expect.any(Function) as unknown),
      );
    });
  });

  describe('Validacion Fail-Fast de Telemetria (processTelemetry)', () => {
    it('debe arrojar BadRequestException si el payload esta vacio', async () => {
      const topic = 'netguard/nodes/esp32-001/telemetry';
      const emptyPayload = Buffer.from('');

      await expect(service.processTelemetry(topic, emptyPayload)).rejects.toThrow(BadRequestException);
    });

    it('debe arrojar BadRequestException ante JSON malformado', async () => {
      const topic = 'netguard/nodes/esp32-001/telemetry';
      const malformedPayload = Buffer.from('{ invalid: json');

      await expect(service.processTelemetry(topic, malformedPayload)).rejects.toThrow(BadRequestException);
    });

    it('debe arrojar BadRequestException si los campos requeridos del DTO faltan o son invalidos', async () => {
      const topic = 'netguard/nodes/esp32-001/telemetry';
      const invalidPayload = Buffer.from(
        JSON.stringify({
          executionId: 'not-a-uuid',
          nodeId: 'esp32-001',
          targetId: 'srv-web-01',
          status: 'INVALID_STATUS',
        }),
      );

      await expect(service.processTelemetry(topic, invalidPayload)).rejects.toThrow(BadRequestException);
    });

    it('debe arrojar BadRequestException si el nodeId del topico no coincide con el payload', async () => {
      const topic = 'netguard/nodes/esp32-001/telemetry';
      const mismatchPayload = Buffer.from(
        JSON.stringify({
          executionId: 'fa58bd8e-a5f2-476a-a1c9-e53fe7e35db4',
          nodeId: 'esp32-other',
          targetId: 'srv-web-01',
          timestamp: new Date().toISOString(),
          status: TelemetryStatus.SUCCESS,
        }),
      );

      await expect(service.processTelemetry(topic, mismatchPayload)).rejects.toThrow(BadRequestException);
    });

    it('debe arrojar NotFoundException si la ejecucion no existe en base de datos', async () => {
      mockPrisma.testExecution.findUnique.mockResolvedValue(null);

      const topic = 'netguard/nodes/esp32-001/telemetry';
      const payload = Buffer.from(
        JSON.stringify({
          executionId: 'fa58bd8e-a5f2-476a-a1c9-e53fe7e35db4',
          nodeId: 'esp32-001',
          targetId: 'srv-web-01',
          timestamp: new Date().toISOString(),
          status: TelemetryStatus.SUCCESS,
        }),
      );

      await expect(service.processTelemetry(topic, payload)).rejects.toThrow(NotFoundException);
    });

    it('debe arrojar BadRequestException si el nodeId de la ejecucion en BD no coincide con la sonda reportante', async () => {
      mockPrisma.testExecution.findUnique.mockResolvedValue({
        ...sampleExecution,
        nodeId: 'esp32-other-node',
      });

      const topic = 'netguard/nodes/esp32-001/telemetry';
      const payload = Buffer.from(
        JSON.stringify({
          executionId: 'fa58bd8e-a5f2-476a-a1c9-e53fe7e35db4',
          nodeId: 'esp32-001',
          targetId: 'srv-web-01',
          timestamp: new Date().toISOString(),
          status: TelemetryStatus.SUCCESS,
        }),
      );

      await expect(service.processTelemetry(topic, payload)).rejects.toThrow(BadRequestException);
    });

    it('debe descartar de forma idempotente telemetria de ejecuciones ya completadas', async () => {
      mockPrisma.testExecution.findUnique.mockResolvedValue({
        ...sampleExecution,
        status: ExecutionStatus.COMPLETED,
      });

      const topic = 'netguard/nodes/esp32-001/telemetry';
      const payload = Buffer.from(
        JSON.stringify({
          executionId: 'fa58bd8e-a5f2-476a-a1c9-e53fe7e35db4',
          nodeId: 'esp32-001',
          targetId: 'srv-web-01',
          timestamp: new Date().toISOString(),
          status: TelemetryStatus.SUCCESS,
        }),
      );

      const result = await service.processTelemetry(topic, payload);
      expect(result).toBeNull();
      expect(mockPrisma.$transaction).not.toHaveBeenCalled();
    });
  });

  describe('Evaluacion y Persistencia Inmutable (Transaccion ACID)', () => {
    it('debe registrar telemetria, evidencia, veredicto PASS y liberar la sonda a ACTIVE', async () => {
      mockPrisma.testExecution.findUnique.mockResolvedValue(sampleExecution);
      mockPrisma.telemetryEvent.create.mockImplementation((args: { data: Record<string, unknown> }) => Promise.resolve({ id: args.data.id, ...args.data }));
      mockPrisma.auditEvidence.create.mockImplementation((args: { data: Record<string, unknown> }) => Promise.resolve({ ...args.data }));
      mockPrisma.testExecution.update.mockResolvedValue({});
      mockPrisma.esp32Node.update.mockResolvedValue({});

      const topic = 'netguard/nodes/esp32-001/telemetry';
      const payload = Buffer.from(
        JSON.stringify({
          executionId: 'fa58bd8e-a5f2-476a-a1c9-e53fe7e35db4',
          nodeId: 'esp32-001',
          targetId: 'srv-web-01',
          timestamp: '2026-10-30T12:02:00Z',
          status: TelemetryStatus.SUCCESS,
          observedResult: ObservedResult.ALLOWED,
          durationMs: 42,
          metrics: {
            rttMs: 42,
            openPorts: [80],
            banner: 'nginx/1.24',
          },
        }),
      );

      const result = await service.processTelemetry(topic, payload);

      expect(result).not.toBeNull();
      expect(result?.verdict).toBe('PASS');
      expect(mockPrisma.telemetryEvent.create).toHaveBeenCalledWith(
        (expect.objectContaining({
          data: (expect.objectContaining({
            executionId: sampleExecution.executionId,
            sourceNodeId: 'esp32-001',
            observedResult: ExpectedResult.ALLOWED,
            durationMs: 42,
          }) as unknown),
        }) as unknown),
      );
      expect(mockPrisma.auditEvidence.create).toHaveBeenCalledWith(
        (expect.objectContaining({
          data: (expect.objectContaining({
            executionId: sampleExecution.executionId,
            auditId: sampleTestCase.auditId,
            testCaseId: sampleTestCase.id,
            nodeId: 'esp32-001',
            expectedResult: ExpectedResult.ALLOWED,
            durationMs: 42,
          }) as unknown),
        }) as unknown),
      );
      expect(mockPrisma.testExecution.update).toHaveBeenCalledWith(
        (expect.objectContaining({
          where: { executionId: sampleExecution.executionId },
          data: (expect.objectContaining({
            status: ExecutionStatus.COMPLETED,
            evaluation: Evaluation.PASS,
          }) as unknown),
        }) as unknown),
      );
      expect(mockPrisma.esp32Node.update).toHaveBeenCalledWith(
        (expect.objectContaining({
          where: { nodeId: 'esp32-001' },
          data: (expect.objectContaining({
            status: NodeStatus.ACTIVE,
            errorReason: null,
          }) as unknown),
        }) as unknown),
      );
    });

    it('debe registrar veredicto FAIL cuando el resultado observado no coincide con el esperado', async () => {
      mockPrisma.testExecution.findUnique.mockResolvedValue({
        ...sampleExecution,
        testCase: {
          ...sampleTestCase,
          expectedResult: ExpectedResult.BLOCKED,
        },
      });
      mockPrisma.telemetryEvent.create.mockImplementation((args: { data: Record<string, unknown> }) => Promise.resolve({ id: args.data.id, ...args.data }));
      mockPrisma.auditEvidence.create.mockImplementation((args: { data: Record<string, unknown> }) => Promise.resolve({ ...args.data }));
      mockPrisma.testExecution.update.mockResolvedValue({});
      mockPrisma.esp32Node.update.mockResolvedValue({});

      const topic = 'netguard/nodes/esp32-001/telemetry';
      const payload = Buffer.from(
        JSON.stringify({
          executionId: 'fa58bd8e-a5f2-476a-a1c9-e53fe7e35db4',
          nodeId: 'esp32-001',
          targetId: 'srv-web-01',
          timestamp: '2026-10-30T12:02:00Z',
          status: TelemetryStatus.SUCCESS,
          observedResult: ObservedResult.ALLOWED,
        }),
      );

      const result = await service.processTelemetry(topic, payload);

      expect(result?.verdict).toBe('FAIL');
      expect(mockPrisma.testExecution.update).toHaveBeenCalledWith(
        (expect.objectContaining({
          data: (expect.objectContaining({
            status: ExecutionStatus.COMPLETED,
            evaluation: Evaluation.FAIL,
          }) as unknown),
        }) as unknown),
      );
    });

    it('debe registrar veredicto ERROR y marcar la ejecucion como ERROR ante fallos tecnicos de la sonda', async () => {
      mockPrisma.testExecution.findUnique.mockResolvedValue(sampleExecution);
      mockPrisma.telemetryEvent.create.mockImplementation((args: { data: Record<string, unknown> }) => Promise.resolve({ id: args.data.id, ...args.data }));
      mockPrisma.auditEvidence.create.mockImplementation((args: { data: Record<string, unknown> }) => Promise.resolve({ ...args.data }));
      mockPrisma.testExecution.update.mockResolvedValue({});
      mockPrisma.esp32Node.update.mockResolvedValue({});

      const topic = 'netguard/nodes/esp32-001/telemetry';
      const payload = Buffer.from(
        JSON.stringify({
          executionId: 'fa58bd8e-a5f2-476a-a1c9-e53fe7e35db4',
          nodeId: 'esp32-001',
          targetId: 'srv-web-01',
          timestamp: '2026-10-30T12:02:00Z',
          status: TelemetryStatus.ERROR,
          error: 'Socket TCP reset por hardware local',
        }),
      );

      const result = await service.processTelemetry(topic, payload);

      expect(result?.verdict).toBe('ERROR');
      expect(mockPrisma.testExecution.update).toHaveBeenCalledWith(
        (expect.objectContaining({
          data: (expect.objectContaining({
            status: ExecutionStatus.ERROR,
            evaluation: Evaluation.ERROR,
            errorCode: 'Socket TCP reset por hardware local',
          }) as unknown),
        }) as unknown),
      );
      expect(mockPrisma.esp32Node.update).toHaveBeenCalledWith(
        (expect.objectContaining({
          where: { nodeId: 'esp32-001' },
          data: (expect.objectContaining({
            status: NodeStatus.ACTIVE,
            errorReason: 'Socket TCP reset por hardware local',
          }) as unknown),
        }) as unknown),
      );
    });
  });

  describe('Consultas de Evidencias (Endpoints Dashboard)', () => {
    it('debe listar evidencias por auditId', async () => {
      const mockList = [{ telemetryId: 'tel-1', auditId: 'AUDIT-LAB-001' }];
      mockPrisma.auditEvidence.findMany.mockResolvedValue(mockList);

      const result = await service.findByAuditId('AUDIT-LAB-001');
      expect(result).toEqual(mockList);
      expect(mockPrisma.auditEvidence.findMany).toHaveBeenCalledWith({
        where: { auditId: 'AUDIT-LAB-001' },
        include: (expect.any(Object) as unknown),
        orderBy: { executionCreatedAt: 'desc' },
      });
    });

    it('debe consultar evidencia individual por telemetryId o executionId', async () => {
      const mockEvidence = { telemetryId: 'tel-1', executionId: 'fa58bd8e-a5f2-476a-a1c9-e53fe7e35db4' };
      mockPrisma.auditEvidence.findFirst.mockResolvedValue(mockEvidence);

      const result = await service.findById('tel-1');
      expect(result).toEqual(mockEvidence);
    });

    it('debe arrojar NotFoundException si la evidencia no existe', async () => {
      mockPrisma.auditEvidence.findFirst.mockResolvedValue(null);

      await expect(service.findById('non-existent')).rejects.toThrow(NotFoundException);
    });

    it('debe consultar historial de evidencias por testCaseId', async () => {
      const mockList = [{ testCaseId: 'c0a80101-0000-0000-0000-000000000001' }];
      mockPrisma.auditEvidence.findMany.mockResolvedValue(mockList);

      const result = await service.findByTestCaseId('c0a80101-0000-0000-0000-000000000001');
      expect(result).toEqual(mockList);
    });
  });

  describe('Ingesta y Evaluacion Forense de Telemetria Edge y LIMITED_RECON (BE-05)', () => {
    const edgeNode: Esp32Node = {
      nodeId: 'opi-edge-01',
      nodeType: NodeType.ORANGE_PI,
      capabilities: ['TCP_CONNECT', 'TCP_PORT_CHECK', 'LIMITED_RECON', 'DNS_CHECK', 'TLS_CHECK', 'PCAP'],
      architecture: 'arm64',
      firmwareVersion: '2.0.0-edge',
      ip: '10.50.10.50',
      logicalSegment: 'USERS',
      status: NodeStatus.EXECUTING,
      lastActivityAt: new Date('2026-11-16T00:00:00Z'),
      errorReason: null,
      registeredAt: new Date('2026-11-16T00:00:00Z'),
      createdAt: new Date('2026-11-16T00:00:00Z'),
      updatedAt: new Date('2026-11-16T00:00:00Z'),
    };

    const edgeReconCase: TestCase = {
      id: 'c0a80101-0000-0000-0000-000000000002',
      auditId: 'AUDIT-EDGE-RECON',
      sourceNodeId: 'opi-edge-01',
      targetId: 'srv-debian-01',
      protocol: 'TCP',
      port: null,
      vector: TestVector.RECONNAISSANCE,
      expectedResult: ExpectedResult.BLOCKED,
      createdAt: new Date('2026-11-16T00:00:00Z'),
    };

    const edgeExecution: TestExecution & { testCase: TestCase; node: Esp32Node } = {
      executionId: 'bb112233-4455-6677-8899-aabbccddeeff',
      testCaseId: edgeReconCase.id,
      nodeId: 'opi-edge-01',
      status: ExecutionStatus.SENT,
      evaluation: null,
      evaluatedAt: null,
      evaluationTelemetryId: null,
      sentAt: new Date('2026-11-16T00:01:00Z'),
      errorCode: null,
      createdAt: new Date('2026-11-16T00:00:00Z'),
      updatedAt: new Date('2026-11-16T00:01:00Z'),
      testCase: edgeReconCase,
      node: edgeNode,
    };

    it('procesa telemetria de LIMITED_RECON persistiendo observaciones individuales por puerto', async () => {
      mockPrisma.testExecution.findUnique.mockResolvedValue(edgeExecution);
      mockPrisma.telemetryEvent.create.mockImplementation((args: { data: Record<string, unknown> }) =>
        Promise.resolve({ id: args.data.id, ...args.data }),
      );
      mockPrisma.auditEvidence.create.mockImplementation((args: { data: Record<string, unknown> }) =>
        Promise.resolve({ ...args.data }),
      );
      mockPrisma.testExecution.update.mockResolvedValue({});
      mockPrisma.esp32Node.update.mockResolvedValue({});

      const topic = 'netguard/nodes/opi-edge-01/telemetry';
      const payload = Buffer.from(
        JSON.stringify({
          executionId: 'bb112233-4455-6677-8899-aabbccddeeff',
          nodeId: 'opi-edge-01',
          targetId: 'srv-debian-01',
          timestamp: '2026-11-16T00:02:00Z',
          status: TelemetryStatus.SUCCESS,
          metrics: {
            openPorts: [8080],
            closedPorts: [80],
            filteredPorts: [22, 443],
          },
        }),
      );

      const result = await service.processTelemetry(topic, payload);

      expect(result).toBeDefined();
      expect(result?.verdict).toBe('FAIL'); // Política esperaba BLOCKED pero se detectó 8080 abierto
      expect(result?.reason).toContain('8080');

      // Verifica que la persistencia en telemetryEvent incluya las observaciones individuales
      expect(mockPrisma.telemetryEvent.create).toHaveBeenCalledWith(
        (expect.objectContaining({
          data: (expect.objectContaining({
            sourceNodeId: 'opi-edge-01',
            observedResult: ObservedResult.ALLOWED,
            details: (expect.objectContaining({
              diagnostic: 'UNAUTHORIZED_PORTS_EXPOSED',
              portObservations: (expect.arrayContaining([
                expect.objectContaining({ port: 8080, status: 'OPEN', observedResult: 'ALLOWED' }),
                expect.objectContaining({ port: 80, status: 'CLOSED', observedResult: 'BLOCKED' }),
                expect.objectContaining({ port: 22, status: 'FILTERED', observedResult: 'BLOCKED' }),
                expect.objectContaining({ port: 443, status: 'FILTERED', observedResult: 'BLOCKED' }),
              ]) as unknown),
            }) as unknown),
          }) as unknown),
        }) as unknown),
      );
    });

    it('dictamina PASS en LIMITED_RECON cuando todos los puertos estan debidamente bloqueados (RST o DROP)', async () => {
      mockPrisma.testExecution.findUnique.mockResolvedValue(edgeExecution);
      mockPrisma.telemetryEvent.create.mockImplementation((args: { data: Record<string, unknown> }) =>
        Promise.resolve({ id: args.data.id, ...args.data }),
      );
      mockPrisma.auditEvidence.create.mockImplementation((args: { data: Record<string, unknown> }) =>
        Promise.resolve({ ...args.data }),
      );
      mockPrisma.testExecution.update.mockResolvedValue({});
      mockPrisma.esp32Node.update.mockResolvedValue({});

      const topic = 'netguard/nodes/opi-edge-01/telemetry';
      const payload = Buffer.from(
        JSON.stringify({
          executionId: 'bb112233-4455-6677-8899-aabbccddeeff',
          nodeId: 'opi-edge-01',
          targetId: 'srv-debian-01',
          timestamp: '2026-11-16T00:02:00Z',
          status: TelemetryStatus.REFUSED,
          metrics: {
            openPorts: [],
            closedPorts: [22, 80],
            filteredPorts: [443, 8080],
          },
        }),
      );

      const result = await service.processTelemetry(topic, payload);

      expect(result?.verdict).toBe('PASS');
      expect(result?.reason).toContain('bloqueo corroborado en 4 puertos');
    });

    it('garantiza idempotencia retornando el resultado previo sin duplicar registros si la ejecucion ya esta COMPLETED', async () => {
      const completedExecution = {
        ...edgeExecution,
        status: ExecutionStatus.COMPLETED,
        evaluation: 'PASS',
      };
      mockPrisma.testExecution.findUnique.mockResolvedValue(completedExecution);
      const existingEvidence = {
        telemetryId: 'tel-prev-01',
        executionId: edgeExecution.executionId,
        auditId: edgeReconCase.auditId,
        telemetry: { id: 'tel-prev-01' },
      };
      mockPrisma.auditEvidence.findFirst.mockResolvedValue(existingEvidence);

      const topic = 'netguard/nodes/opi-edge-01/telemetry';
      const payload = Buffer.from(
        JSON.stringify({
          executionId: edgeExecution.executionId,
          nodeId: 'opi-edge-01',
          targetId: 'srv-debian-01',
          timestamp: '2026-11-16T00:03:00Z',
          status: TelemetryStatus.SUCCESS,
        }),
      );

      const result = await service.processTelemetry(topic, payload);

      expect(result).toBeDefined();
      expect(result?.reason).toContain('idempotente');
      expect(mockPrisma.telemetryEvent.create).not.toHaveBeenCalled();
      expect(mockPrisma.auditEvidence.create).not.toHaveBeenCalled();
    });
  });

  describe('Ingesta y Evaluacion Forense de Vectores DNS_CHECK y TLS_CHECK (BE-06)', () => {
    const edgeNode: Esp32Node = {
      nodeId: 'opi-edge-01',
      nodeType: NodeType.ORANGE_PI,
      capabilities: ['TCP_CONNECT', 'TCP_PORT_CHECK', 'LIMITED_RECON', 'DNS_CHECK', 'TLS_CHECK', 'PCAP'],
      architecture: 'arm64',
      firmwareVersion: '2.0.0-edge',
      ip: '10.50.10.50',
      logicalSegment: 'USERS',
      status: NodeStatus.EXECUTING,
      lastActivityAt: new Date('2026-11-16T00:00:00Z'),
      errorReason: null,
      registeredAt: new Date('2026-11-16T00:00:00Z'),
      createdAt: new Date('2026-11-16T00:00:00Z'),
      updatedAt: new Date('2026-11-16T00:00:00Z'),
    };

    const edgeDnsCase: TestCase = {
      id: 'c0a80101-0000-0000-0000-000000000003',
      auditId: 'AUDIT-EDGE-DNS',
      sourceNodeId: 'opi-edge-01',
      targetId: 'asset-dns-server',
      protocol: 'DNS',
      port: 53,
      vector: TestVector.CONNECTIVITY,
      expectedResult: ExpectedResult.ALLOWED,
      createdAt: new Date('2026-11-16T00:00:00Z'),
    };

    const edgeDnsExecution: TestExecution & { testCase: TestCase; node: Esp32Node } = {
      executionId: 'd3d9043d-efe3-6776-dc7f-d731f7e789dd',
      testCaseId: edgeDnsCase.id,
      nodeId: 'opi-edge-01',
      status: ExecutionStatus.SENT,
      evaluation: null,
      evaluatedAt: null,
      evaluationTelemetryId: null,
      sentAt: new Date('2026-11-16T00:01:00Z'),
      errorCode: null,
      createdAt: new Date('2026-11-16T00:00:00Z'),
      updatedAt: new Date('2026-11-16T00:01:00Z'),
      testCase: edgeDnsCase,
      node: edgeNode,
    };

    const edgeTlsCase: TestCase = {
      id: 'c0a80101-0000-0000-0000-000000000004',
      auditId: 'AUDIT-EDGE-TLS',
      sourceNodeId: 'opi-edge-01',
      targetId: 'asset-srv-debian',
      protocol: 'TLS',
      port: 443,
      vector: TestVector.TLS_AUDIT,
      expectedResult: ExpectedResult.ALLOWED,
      createdAt: new Date('2026-11-16T00:00:00Z'),
    };

    const edgeTlsExecution: TestExecution & { testCase: TestCase; node: Esp32Node } = {
      executionId: 'e4ea054e-fff4-7887-ed8f-e842a8f890ee',
      testCaseId: edgeTlsCase.id,
      nodeId: 'opi-edge-01',
      status: ExecutionStatus.SENT,
      evaluation: null,
      evaluatedAt: null,
      evaluationTelemetryId: null,
      sentAt: new Date('2026-11-16T00:01:00Z'),
      errorCode: null,
      createdAt: new Date('2026-11-16T00:00:00Z'),
      updatedAt: new Date('2026-11-16T00:01:00Z'),
      testCase: edgeTlsCase,
      node: edgeNode,
    };

    it('procesa telemetria DNS_CHECK persistiendo dnsDetails, RCODE y resolucion hacia PostgreSQL', async () => {
      mockPrisma.testExecution.findUnique.mockResolvedValue(edgeDnsExecution);
      mockPrisma.telemetryEvent.create.mockImplementation((args: { data: Record<string, unknown> }) =>
        Promise.resolve({ id: args.data.id, ...args.data }),
      );
      mockPrisma.auditEvidence.create.mockImplementation((args: { data: Record<string, unknown> }) =>
        Promise.resolve({ ...args.data }),
      );
      mockPrisma.testExecution.update.mockResolvedValue({});
      mockPrisma.esp32Node.update.mockResolvedValue({});

      const topic = 'netguard/nodes/opi-edge-01/telemetry';
      const payload = Buffer.from(
        JSON.stringify({
          executionId: 'd3d9043d-efe3-6776-dc7f-d731f7e789dd',
          nodeId: 'opi-edge-01',
          targetId: 'asset-dns-server',
          timestamp: '2026-11-14T11:10:02.000Z',
          status: TelemetryStatus.SUCCESS,
          observedResult: ObservedResult.ALLOWED,
          durationMs: 15,
          vector: 'DNS_CHECK',
          metrics: {
            rttMs: 15,
            dnsDetails: {
              queryDomain: 'internal.service.netguard.local',
              resolvedIps: ['10.50.20.10'],
              responseCode: 'NOERROR',
              authoritative: true,
            },
          },
        }),
      );

      const result = await service.processTelemetry(topic, payload);

      expect(result).toBeDefined();
      expect(result?.verdict).toBe('PASS');
      expect(result?.reason).toContain('internal.service.netguard.local');
      expect(result?.reason).toContain('10.50.20.10');

      expect(mockPrisma.telemetryEvent.create).toHaveBeenCalledWith(
        (expect.objectContaining({
          data: (expect.objectContaining({
            sourceNodeId: 'opi-edge-01',
            details: (expect.objectContaining({
              diagnostic: 'DNS_RESOLUTION_SUCCESS',
              dnsDetails: (expect.objectContaining({
                queryDomain: 'internal.service.netguard.local',
                resolvedIps: ['10.50.20.10'],
                responseCode: 'NOERROR',
              }) as unknown),
            }) as unknown),
          }) as unknown),
        }) as unknown),
      );

      expect(mockEventsGateway.emitExecutionCompleted).toHaveBeenCalledWith(
        (expect.objectContaining({
          verdict: 'PASS',
          vector: 'DNS_CHECK',
          dnsDetails: (expect.objectContaining({
            queryDomain: 'internal.service.netguard.local',
          }) as unknown),
        }) as unknown),
      );
    });

    it('procesa telemetria TLS_CHECK persistiendo detalles de certificado, version TLS y cipher', async () => {
      mockPrisma.testExecution.findUnique.mockResolvedValue(edgeTlsExecution);
      mockPrisma.telemetryEvent.create.mockImplementation((args: { data: Record<string, unknown> }) =>
        Promise.resolve({ id: args.data.id, ...args.data }),
      );
      mockPrisma.auditEvidence.create.mockImplementation((args: { data: Record<string, unknown> }) =>
        Promise.resolve({ ...args.data }),
      );
      mockPrisma.testExecution.update.mockResolvedValue({});
      mockPrisma.esp32Node.update.mockResolvedValue({});

      const topic = 'netguard/nodes/opi-edge-01/telemetry';
      const payload = Buffer.from(
        JSON.stringify({
          executionId: 'e4ea054e-fff4-7887-ed8f-e842a8f890ee',
          nodeId: 'opi-edge-01',
          targetId: 'asset-srv-debian',
          timestamp: '2026-11-14T11:15:02.000Z',
          status: TelemetryStatus.SUCCESS,
          observedResult: ObservedResult.ALLOWED,
          durationMs: 85,
          vector: 'TLS_CHECK',
          metrics: {
            tlsDetails: {
              tlsVersion: 'TLSv1.3',
              cipherSuite: 'TLS_AES_256_GCM_SHA384',
              peerCertificateSubject: 'CN=secure.netguard.local',
              peerCertificateIssuer: 'CN=NetGuard Root CA',
              validUntil: '2027-11-14T00:00:00.000Z',
              handshakeSuccessful: true,
            },
          },
        }),
      );

      const result = await service.processTelemetry(topic, payload);

      expect(result).toBeDefined();
      expect(result?.verdict).toBe('PASS');
      expect(result?.reason).toContain('TLSv1.3');

      expect(mockPrisma.telemetryEvent.create).toHaveBeenCalledWith(
        (expect.objectContaining({
          data: (expect.objectContaining({
            sourceNodeId: 'opi-edge-01',
            details: (expect.objectContaining({
              diagnostic: 'TLS_NEGOTIATION_SUCCESS',
              tlsDetails: (expect.objectContaining({
                tlsVersion: 'TLSv1.3',
                cipherSuite: 'TLS_AES_256_GCM_SHA384',
                peerCertificateSubject: 'CN=secure.netguard.local',
              }) as unknown),
            }) as unknown),
          }) as unknown),
        }) as unknown),
      );

      expect(mockEventsGateway.emitExecutionCompleted).toHaveBeenCalledWith(
        (expect.objectContaining({
          verdict: 'PASS',
          vector: 'TLS_CHECK',
          tlsDetails: (expect.objectContaining({
            tlsVersion: 'TLSv1.3',
          }) as unknown),
        }) as unknown),
      );
    });

    it('evalua correctamente NXDOMAIN y certificados invalidos sin marcarlos automaticamente como error generico', async () => {
      const blockedDnsCase: TestCase = {
        ...edgeDnsCase,
        expectedResult: ExpectedResult.BLOCKED,
      };
      const blockedDnsExecution: TestExecution & { testCase: TestCase; node: Esp32Node } = {
        ...edgeDnsExecution,
        testCase: blockedDnsCase,
      };
      mockPrisma.testExecution.findUnique.mockResolvedValue(blockedDnsExecution);
      mockPrisma.telemetryEvent.create.mockImplementation((args: { data: Record<string, unknown> }) =>
        Promise.resolve({ id: args.data.id, ...args.data }),
      );
      mockPrisma.auditEvidence.create.mockImplementation((args: { data: Record<string, unknown> }) =>
        Promise.resolve({ ...args.data }),
      );
      mockPrisma.testExecution.update.mockResolvedValue({});
      mockPrisma.esp32Node.update.mockResolvedValue({});

      const topic = 'netguard/nodes/opi-edge-01/telemetry';
      const payload = Buffer.from(
        JSON.stringify({
          executionId: 'd3d9043d-efe3-6776-dc7f-d731f7e789dd',
          nodeId: 'opi-edge-01',
          targetId: 'asset-dns-server',
          timestamp: '2026-11-14T11:10:02.000Z',
          status: TelemetryStatus.SUCCESS,
          vector: 'DNS_CHECK',
          metrics: {
            dnsDetails: {
              queryDomain: 'blocked.blackhole.local',
              resolvedIps: [],
              responseCode: 'NXDOMAIN',
            },
          },
        }),
      );

      const result = await service.processTelemetry(topic, payload);

      expect(result).toBeDefined();
      expect(result?.verdict).toBe('PASS');
      expect(result?.reason).toContain('NXDOMAIN');
    });
  });

  describe('Progreso de ejecucion, errores MQTT y referencias PCAP (BE-08)', () => {
    it('suscribe los canales telemetry, result y error al inicializar el modulo', async () => {
      await service.onModuleInit();
      expect(mockSubscriber.subscribe).toHaveBeenCalledWith(
        'netguard/nodes/+/telemetry',
        (expect.any(Function) as unknown),
      );
      expect(mockSubscriber.subscribe).toHaveBeenCalledWith(
        'netguard/nodes/+/result',
        (expect.any(Function) as unknown),
      );
      expect(mockSubscriber.subscribe).toHaveBeenCalledWith(
        'netguard/nodes/+/error',
        (expect.any(Function) as unknown),
      );
    });

    it('transiciona SENT -> RECEIVED -> RUNNING e ignora regresion RUNNING -> RECEIVED', async () => {
      mockPrisma.testExecution.findUnique
        .mockResolvedValueOnce({ ...sampleExecution, status: ExecutionStatus.SENT })
        .mockResolvedValueOnce({ ...sampleExecution, status: ExecutionStatus.RECEIVED })
        .mockResolvedValueOnce({ ...sampleExecution, status: ExecutionStatus.RUNNING });
      mockPrisma.testExecution.update.mockResolvedValue({});

      const receivedOutcome = await service.processExecutionProgress(
        'netguard/nodes/esp32-001/result',
        Buffer.from(
          JSON.stringify({
            executionId: sampleExecution.executionId,
            nodeId: 'esp32-001',
            status: 'RECEIVED',
            vector: 'PCAP',
            timestamp: '2026-11-16T10:00:01.000Z',
          }),
        ),
      );

      expect(receivedOutcome).toEqual({
        executionId: sampleExecution.executionId,
        nodeId: 'esp32-001',
        status: ExecutionStatus.RECEIVED,
        updated: true,
      });

      const runningOutcome = await service.processExecutionProgress(
        'netguard/nodes/esp32-001/result',
        Buffer.from(
          JSON.stringify({
            executionId: sampleExecution.executionId,
            nodeId: 'esp32-001',
            status: 'RUNNING',
            vector: 'PCAP',
            timestamp: '2026-11-16T10:00:02.000Z',
          }),
        ),
      );

      expect(runningOutcome).toEqual({
        executionId: sampleExecution.executionId,
        nodeId: 'esp32-001',
        status: ExecutionStatus.RUNNING,
        updated: true,
      });

      const downgraded = await service.processExecutionProgress(
        'netguard/nodes/esp32-001/result',
        Buffer.from(
          JSON.stringify({
            executionId: sampleExecution.executionId,
            nodeId: 'esp32-001',
            status: 'RECEIVED',
            vector: 'PCAP',
          }),
        ),
      );

      expect(downgraded).toEqual({
        executionId: sampleExecution.executionId,
        nodeId: 'esp32-001',
        status: ExecutionStatus.RUNNING,
        updated: false,
      });
      expect(mockEventsGateway.emitExecutionLifecycle).toHaveBeenCalledTimes(2);
    });

    it('procesa error de sonda y transiciona ejecucion a ERROR con codigo de error', async () => {
      mockPrisma.testExecution.findUnique.mockResolvedValue({
        ...sampleExecution,
        status: ExecutionStatus.RUNNING,
      });
      mockPrisma.testExecution.update.mockResolvedValue({});

      const outcome = await service.processExecutionError(
        'netguard/nodes/esp32-001/error',
        Buffer.from(
          JSON.stringify({
            executionId: sampleExecution.executionId,
            nodeId: 'esp32-001',
            errorCode: 'PCAP_INTERFACE_DOWN',
            error: 'La interfaz eth0 no esta disponible',
            vector: 'PCAP',
          }),
        ),
      );

      expect(outcome).toEqual({
        executionId: sampleExecution.executionId,
        nodeId: 'esp32-001',
        status: ExecutionStatus.ERROR,
        updated: true,
      });
      expect(mockPrisma.testExecution.update).toHaveBeenCalledWith(
        (expect.objectContaining({
          where: { executionId: sampleExecution.executionId },
          data: expect.objectContaining({
            status: ExecutionStatus.ERROR,
            evaluation: Evaluation.ERROR,
            errorCode: 'PCAP_INTERFACE_DOWN',
          }) as unknown,
        }) as unknown),
      );
      expect(mockEventsGateway.emitExecutionLifecycle).toHaveBeenCalledWith(
        expect.objectContaining({
          executionId: sampleExecution.executionId,
          status: 'ERROR',
          errorCode: 'PCAP_INTERFACE_DOWN',
        }),
      );
    });

    it('propaga referencias pcapEvidences verificadas al completar telemetria', async () => {
      const pcapId = '44444444-4444-4444-8444-444444444444';
      mockPrisma.testExecution.findUnique.mockResolvedValue({ ...sampleExecution });
      mockPrisma.telemetryEvent.create.mockResolvedValue({ id: 501 });
      mockPrisma.auditEvidence.create.mockResolvedValue({ id: 'ev-pcap-1' });
      mockPrisma.testExecution.update.mockResolvedValue({
        executionId: sampleExecution.executionId,
        status: ExecutionStatus.COMPLETED,
        evaluation: Evaluation.PASS,
      });
      mockPrisma.pcapEvidence.findMany.mockResolvedValue([
        {
          id: pcapId,
          fileName: `${sampleExecution.executionId}.pcap`,
          fileSizeBytes: 128,
          sha256Hash: 'd'.repeat(64),
          status: 'VERIFIED',
        },
      ]);

      await service.processTelemetry(
        'netguard/nodes/esp32-001/telemetry',
        Buffer.from(
          JSON.stringify({
            executionId: sampleExecution.executionId,
            nodeId: 'esp32-001',
            targetId: 'asset-web-01',
            timestamp: '2026-11-16T10:00:05.000Z',
            status: TelemetryStatus.SUCCESS,
            observedResult: ObservedResult.ALLOWED,
            durationMs: 120,
            vector: 'PCAP',
            metrics: {
              pcapEvidence: {
                pcapSha256: 'd'.repeat(64),
                pcapSizeBytes: 128,
              },
            },
          }),
        ),
      );

      expect(mockEventsGateway.emitExecutionCompleted).toHaveBeenCalledWith(
        expect.objectContaining({
          executionId: sampleExecution.executionId,
          pcapEvidences: [
            expect.objectContaining({
              id: pcapId,
              sha256Hash: 'd'.repeat(64),
              downloadUrl: `/api/v1/evidence/pcap/${pcapId}/download`,
            }),
          ],
        }),
      );
    });
  });
});
