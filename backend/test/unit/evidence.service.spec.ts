import { BadRequestException, NotFoundException } from '@nestjs/common';
import { EvidenceService } from '../../src/modules/audits/evidence/evidence.service';
import { EvaluationEngineService } from '../../src/modules/audits/evidence/evaluation-engine.service';
import type { PrismaService } from '../../src/shared/infrastructure/persistence/prisma.service';
import type { MessageSubscriberPort } from '../../src/shared/application/ports/message-subscriber.port';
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

    service = new EvidenceService(
      mockPrisma as unknown as PrismaService,
      evaluator,
      mockSubscriber as unknown as MessageSubscriberPort,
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
});
