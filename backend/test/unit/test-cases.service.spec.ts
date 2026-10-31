import { BadRequestException, ConflictException, NotFoundException, ServiceUnavailableException, UnprocessableEntityException } from '@nestjs/common';
import { TestCasesService } from '../../src/modules/test-cases/test-cases.service';
import type { PrismaService } from '../../src/shared/infrastructure/persistence/prisma.service';
import type { TopologyService } from '../../src/modules/topology/topology.service';
import type { NodesService } from '../../src/modules/nodes/nodes.service';
import type { MessagePublisherPort } from '../../src/shared/application/ports/message-publisher.port';
import { Evaluation, ExecutionStatus, ExpectedResult, NodeStatus, TestVector, type Esp32Node, type NetworkAsset, type TestCase, type TestExecution } from '../../src/generated/prisma/client';
import { TargetMissingIpError, TestCaseNotFoundError } from '../../src/modules/test-cases/domain/test-case.errors';
import { TopologyReferenceNotFoundError } from '../../src/modules/topology/domain/topology.errors';

describe('TestCasesService (NE-32 / HU-007, NE-33 / Catálogo, NE-34 / Despacho MQTT, NE-35 / IP Real)', () => {
  let service: TestCasesService;
  let mockPrisma: {
    esp32Node: {
      findUnique: jest.Mock;
      update: jest.Mock;
    };
    testCase: {
      create: jest.Mock;
      findMany: jest.Mock;
      findUnique: jest.Mock;
    };
    testExecution: {
      create: jest.Mock;
      update: jest.Mock;
      findUnique: jest.Mock;
    };
    networkAsset: {
      findMany: jest.Mock;
      findUnique: jest.Mock;
    };
    $transaction: jest.Mock;
  };
  let mockTopologyService: {
    validateTargetAsset: jest.Mock;
  };
  let mockNodesService: {
    findById: jest.Mock;
  };
  let mockPublisher: {
    publish: jest.Mock;
  };

  const sampleNode: Esp32Node = {
    nodeId: 'esp32-001',
    firmwareVersion: '1.0.0',
    ip: '192.168.10.15',
    logicalSegment: 'laboratorio-b',
    status: NodeStatus.ACTIVE,
    lastActivityAt: new Date('2026-10-30T12:00:00Z'),
    errorReason: null,
    registeredAt: new Date('2026-10-30T12:00:00Z'),
    createdAt: new Date('2026-10-30T12:00:00Z'),
    updatedAt: new Date('2026-10-30T12:00:00Z'),
  };

  const sampleTarget: NetworkAsset = {
    id: 'srv-web-01',
    name: 'Servidor Web Nginx',
    type: 'WEB_SERVER',
    ip: '192.0.2.10',
    segmentId: 'dmz-servicios',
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

  beforeEach(() => {
    mockPrisma = {
      esp32Node: {
        findUnique: jest.fn(),
        update: jest.fn(),
      },
      testCase: {
        create: jest.fn(),
        findMany: jest.fn(),
        findUnique: jest.fn(),
      },
      testExecution: {
        create: jest.fn(),
        update: jest.fn(),
        findUnique: jest.fn(),
      },
      networkAsset: {
        findMany: jest.fn(),
        findUnique: jest.fn(),
      },
      $transaction: jest.fn((promises) => Promise.all(promises)),
    };

    mockTopologyService = {
      validateTargetAsset: jest.fn().mockResolvedValue(sampleTarget),
    };

    mockNodesService = {
      findById: jest.fn().mockResolvedValue(sampleNode),
    };

    mockPublisher = {
      publish: jest.fn().mockResolvedValue(undefined),
    };

    service = new TestCasesService(
      mockPrisma as unknown as PrismaService,
      mockTopologyService as unknown as TopologyService,
      mockNodesService as unknown as NodesService,
      mockPublisher as unknown as MessagePublisherPort,
    );
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  // ---------------------------------------------------------------------------
  // 1. CATÁLOGO DE AUDITORÍAS (RESUELVE DEFICIENCIA 1 - NE-33)
  // ---------------------------------------------------------------------------
  describe('getCatalog', () => {
    it('retorna la lista de plantillas de auditoría con los vectores de red admitidos', () => {
      const catalog = service.getCatalog();

      expect(catalog).toBeDefined();
      expect(catalog.length).toBeGreaterThanOrEqual(5);

      const httpTemplate = catalog.find((t) => t.templateId === 'TCP_CONNECTIVITY_HTTP');
      expect(httpTemplate).toBeDefined();
      expect(httpTemplate?.vector).toBe(TestVector.CONNECTIVITY);
      expect(httpTemplate?.defaultPort).toBe(80);

      const tlsTemplate = catalog.find((t) => t.templateId === 'TLS_SECURITY_AUDIT');
      expect(tlsTemplate).toBeDefined();
      expect(tlsTemplate?.vector).toBe(TestVector.TLS_AUDIT);
      expect(tlsTemplate?.defaultPort).toBe(443);

      const reconTemplate = catalog.find((t) => t.templateId === 'PORT_SCAN_RECON');
      expect(reconTemplate).toBeDefined();
      expect(reconTemplate?.vector).toBe(TestVector.RECONNAISSANCE);
    });
  });

  // ---------------------------------------------------------------------------
  // 2. DEFINICIÓN DE CASOS DE AUDITORÍA (NE-32, NE-35)
  // ---------------------------------------------------------------------------
  describe('createTestCase', () => {
    it('crea un caso de prueba cuando la sonda y el objetivo existen en el inventario', async () => {
      mockPrisma.esp32Node.findUnique.mockResolvedValueOnce(sampleNode);
      mockTopologyService.validateTargetAsset.mockResolvedValueOnce(sampleTarget);
      mockPrisma.testCase.create.mockResolvedValueOnce(sampleTestCase);

      const dto = {
        auditId: 'AUDIT-LAB-001',
        sourceNodeId: 'esp32-001',
        targetId: 'srv-web-01',
        protocol: 'TCP',
        port: 80,
        vector: TestVector.CONNECTIVITY,
        expectedResult: ExpectedResult.ALLOWED,
      };

      const result = await service.createTestCase(dto);

      expect(result.id).toBe(sampleTestCase.id);
      expect(result.targetIp).toBe(sampleTarget.ip);
      expect(result.targetName).toBe(sampleTarget.name);
      expect(mockTopologyService.validateTargetAsset).toHaveBeenCalledWith('srv-web-01');
    });

    it('rechaza la creación si la sonda física no está registrada en el sistema', async () => {
      mockPrisma.esp32Node.findUnique.mockResolvedValueOnce(null);

      const dto = {
        auditId: 'AUDIT-LAB-001',
        sourceNodeId: 'esp32-desconocido',
        targetId: 'srv-web-01',
        protocol: 'TCP',
        port: 80,
        vector: TestVector.CONNECTIVITY,
        expectedResult: ExpectedResult.ALLOWED,
      };

      await expect(service.createTestCase(dto)).rejects.toThrow(NotFoundException);
    });

    it('rechaza la creación si el objetivo no existe en la topología (RESUELVE DEFICIENCIA 2)', async () => {
      mockPrisma.esp32Node.findUnique.mockResolvedValueOnce(sampleNode);
      mockTopologyService.validateTargetAsset.mockRejectedValueOnce(
        new TopologyReferenceNotFoundError("Activo 'srv-fantasma' no encontrado"),
      );

      const dto = {
        auditId: 'AUDIT-LAB-001',
        sourceNodeId: 'esp32-001',
        targetId: 'srv-fantasma',
        protocol: 'TCP',
        port: 80,
        vector: TestVector.CONNECTIVITY,
        expectedResult: ExpectedResult.ALLOWED,
      };

      await expect(service.createTestCase(dto)).rejects.toThrow(TopologyReferenceNotFoundError);
      expect(mockPrisma.testCase.create).not.toHaveBeenCalled();
    });

    it('rechaza si el objetivo existe pero no tiene dirección IP asignada', async () => {
      mockPrisma.esp32Node.findUnique.mockResolvedValueOnce(sampleNode);
      mockTopologyService.validateTargetAsset.mockResolvedValueOnce({
        ...sampleTarget,
        ip: null,
      });

      const dto = {
        auditId: 'AUDIT-LAB-001',
        sourceNodeId: 'esp32-001',
        targetId: 'srv-sin-ip',
        protocol: 'TCP',
        port: 80,
        vector: TestVector.CONNECTIVITY,
        expectedResult: ExpectedResult.ALLOWED,
      };

      await expect(service.createTestCase(dto)).rejects.toThrow(TargetMissingIpError);
      expect(mockPrisma.testCase.create).not.toHaveBeenCalled();
    });

    it('exige puerto obligatorio para vectores CONNECTIVITY y TLS_AUDIT', async () => {
      mockPrisma.esp32Node.findUnique.mockResolvedValueOnce(sampleNode);
      mockTopologyService.validateTargetAsset.mockResolvedValueOnce(sampleTarget);

      const dto = {
        auditId: 'AUDIT-LAB-001',
        sourceNodeId: 'esp32-001',
        targetId: 'srv-web-01',
        protocol: 'TCP',
        vector: TestVector.CONNECTIVITY,
        expectedResult: ExpectedResult.ALLOWED,
      };

      await expect(service.createTestCase(dto)).rejects.toThrow(BadRequestException);
    });
  });

  // ---------------------------------------------------------------------------
  // 3. CONSULTA Y LISTADO (NE-33)
  // ---------------------------------------------------------------------------
  describe('findAll', () => {
    it('retorna la lista de casos enriquecidos con su IP real resuelta', async () => {
      mockPrisma.testCase.findMany.mockResolvedValueOnce([sampleTestCase]);
      mockPrisma.networkAsset.findMany.mockResolvedValueOnce([sampleTarget]);

      const results = await service.findAll();

      expect(results).toHaveLength(1);
      expect(results[0].id).toBe(sampleTestCase.id);
      expect(results[0].targetIp).toBe('192.0.2.10');
      expect(results[0].targetName).toBe('Servidor Web Nginx');
    });
  });

  // ---------------------------------------------------------------------------
  // 4. DESPACHO DE ÓRDENES MQTT CON IP REAL RESUELTA (NE-34, NE-35)
  // ---------------------------------------------------------------------------
  describe('executeTestCase', () => {
    it('despacha con éxito una orden MQTT con la IP real resuelta y bloquea el nodo a EXECUTING', async () => {
      mockPrisma.testCase.findUnique.mockResolvedValueOnce(sampleTestCase);
      mockPrisma.esp32Node.findUnique.mockResolvedValueOnce(sampleNode); // status: ACTIVE
      mockTopologyService.validateTargetAsset.mockResolvedValueOnce(sampleTarget); // ip: 192.0.2.10
      mockPrisma.testExecution.create.mockResolvedValueOnce({});
      mockPrisma.esp32Node.update.mockResolvedValueOnce({});
      mockPrisma.testExecution.update.mockResolvedValueOnce({});

      const result = await service.executeTestCase(sampleTestCase.id);

      expect(result.status).toBe(ExecutionStatus.SENT);
      expect(result.nodeId).toBe('esp32-001');

      // Comprobar que el comando incluye la IP Real (NE-35)
      expect(result.command.targetIp).toBe('192.0.2.10');
      expect(result.command.targetId).toBe('srv-web-01');
      expect(result.command.vector).toBe(TestVector.CONNECTIVITY);
      expect(result.command.port).toBe(80);

      // Comprobar que publicó en el tópico seguro MQTT
      expect(mockPublisher.publish).toHaveBeenCalledWith(
        'netguard/nodes/esp32-001/command',
        expect.stringContaining('"targetIp":"192.0.2.10"'),
      );

      // Comprobar que reservó la ejecución y bloqueó el nodo en la BD
      expect(mockPrisma.$transaction).toHaveBeenCalled();
    });

    it('rechaza la orden si el nodo auditor ya se encuentra en estado EXECUTING', async () => {
      mockPrisma.testCase.findUnique.mockResolvedValueOnce(sampleTestCase);
      mockPrisma.esp32Node.findUnique.mockResolvedValueOnce({
        ...sampleNode,
        status: NodeStatus.EXECUTING, // Ya ocupado
      });

      await expect(service.executeTestCase(sampleTestCase.id)).rejects.toThrow(ConflictException);
      expect(mockPublisher.publish).not.toHaveBeenCalled();
    });

    it('rechaza la orden si el nodo auditor se encuentra en estado INACTIVE', async () => {
      mockPrisma.testCase.findUnique.mockResolvedValueOnce(sampleTestCase);
      mockPrisma.esp32Node.findUnique.mockResolvedValueOnce({
        ...sampleNode,
        status: NodeStatus.INACTIVE,
      });

      await expect(service.executeTestCase(sampleTestCase.id)).rejects.toThrow(ConflictException);
      expect(mockPublisher.publish).not.toHaveBeenCalled();
    });

    it('rechaza la orden si el nodo auditor se encuentra en estado ERROR', async () => {
      mockPrisma.testCase.findUnique.mockResolvedValueOnce(sampleTestCase);
      mockPrisma.esp32Node.findUnique.mockResolvedValueOnce({
        ...sampleNode,
        status: NodeStatus.ERROR,
        errorReason: 'Falla de hardware WiFi',
      });

      await expect(service.executeTestCase(sampleTestCase.id)).rejects.toThrow(ConflictException);
      expect(mockPublisher.publish).not.toHaveBeenCalled();
    });

    it('libera la sonda a ACTIVE y marca la ejecución en ERROR si el broker MQTT falla al entregar (PREVENCIÓN DEFICIENCIA 3)', async () => {
      mockPrisma.testCase.findUnique.mockResolvedValueOnce(sampleTestCase);
      mockPrisma.esp32Node.findUnique.mockResolvedValueOnce(sampleNode);
      mockTopologyService.validateTargetAsset.mockResolvedValueOnce(sampleTarget);
      mockPrisma.testExecution.create.mockResolvedValueOnce({});
      mockPrisma.esp32Node.update.mockResolvedValueOnce({});

      // Simular fallo de socket / broker MQTT
      mockPublisher.publish.mockRejectedValueOnce(new Error('Broker TLS connection dropped'));

      mockPrisma.testExecution.update.mockResolvedValueOnce({});

      await expect(service.executeTestCase(sampleTestCase.id)).rejects.toThrow(
        ServiceUnavailableException,
      );

      // Comprobar que ejecutó la compensación liberando la sonda a ACTIVE
      expect(mockPrisma.esp32Node.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { nodeId: 'esp32-001' },
          data: expect.objectContaining({ status: NodeStatus.ACTIVE }),
        }),
      );
    });
  });
});
