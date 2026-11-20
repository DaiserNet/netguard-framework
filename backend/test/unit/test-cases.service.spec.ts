import * as fs from 'node:fs';
import * as path from 'node:path';
import Ajv from 'ajv';
import addFormats from 'ajv-formats';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { TestCasesService } from '../../src/modules/test-cases/test-cases.service';
import type { PrismaService } from '../../src/shared/infrastructure/persistence/prisma.service';
import type { TopologyService } from '../../src/modules/topology/topology.service';
import type { NodesService } from '../../src/modules/nodes/nodes.service';
import { ExecutionStatus, ExpectedResult, NodeStatus, NodeType, TestVector, type Esp32Node, type NetworkAsset, type TestCase } from '../../src/generated/prisma/client';
import { TargetMissingIpError } from '../../src/modules/test-cases/domain/test-case.errors';
import { TopologyReferenceNotFoundError } from '../../src/modules/topology/domain/topology.errors';
import {
  CAPABILITIES_CATALOG,
  isNodeCompatibleWithVector,
  validateVectorParameters,
} from '../../src/modules/test-cases/catalog/capabilities.catalog';

describe('TestCasesService (NE-32 / HU-007, NE-33 / Catálogo, NE-34 / Despacho MQTT, NE-35 / IP Real, BE-04 / NE-75)', () => {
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
    nodeType: NodeType.ESP32,
    capabilities: ['CONNECTIVITY', 'TCP_CONNECT', 'LIMITED_RECON'],
    architecture: 'xtensa',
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
      mockPublisher,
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
        (expect.stringContaining('"targetIp":"192.0.2.10"') as unknown),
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
        (expect.objectContaining({
          where: { nodeId: 'esp32-001' },
          data: (expect.objectContaining({ status: NodeStatus.ACTIVE }) as unknown),
        }) as unknown),
      );
    });
  });

  // ---------------------------------------------------------------------------
  // 5. MOTOR DE POLÍTICAS DE AUDITORÍA Y DESPACHO SEGÚN CAPABILITIES (BE-04 / NE-75)
  // ---------------------------------------------------------------------------
  describe('Motor de Políticas de Auditoría y Despacho según Capabilities (BE-04 / NE-75)', () => {
    const sampleOrangePiNode: Esp32Node = {
      nodeId: 'opi-edge-01',
      nodeType: NodeType.ORANGE_PI,
      capabilities: ['TCP_CONNECT', 'TCP_PORT_CHECK', 'LIMITED_RECON', 'DNS_CHECK', 'TLS_CHECK', 'PCAP'],
      architecture: 'arm64',
      firmwareVersion: '2.0.0-edge',
      ip: '192.168.10.50',
      logicalSegment: 'laboratorio-b',
      status: NodeStatus.ACTIVE,
      lastActivityAt: new Date('2026-11-15T12:00:00Z'),
      errorReason: null,
      registeredAt: new Date('2026-11-15T12:00:00Z'),
      createdAt: new Date('2026-11-15T12:00:00Z'),
      updatedAt: new Date('2026-11-15T12:00:00Z'),
    };

    const sampleDnsTarget: NetworkAsset = {
      id: 'srv-dns-01',
      name: 'Servidor DNS Interno',
      type: 'DNS_SERVER',
      ip: '10.50.20.2',
      segmentId: 'dmz-servicios',
    };

    let validateCommandSchema: ReturnType<Ajv['compile']>;

    beforeAll(() => {
      const ajv = new Ajv({ allErrors: true, strict: false });
      addFormats(ajv);
      const schemaPath = path.resolve(__dirname, '../../../contracts/commands/audit-command.schema.json');
      const schema = JSON.parse(fs.readFileSync(schemaPath, 'utf8')) as Record<string, unknown>;
      validateCommandSchema = ajv.compile(schema);
    });

    it('rechaza con 422 Unprocessable Entity al intentar despachar DNS_CHECK o PCAP hacia una sonda ESP32 sin esa capability', async () => {
      mockPrisma.testCase.findUnique.mockResolvedValue(sampleTestCase);
      mockPrisma.esp32Node.findUnique.mockResolvedValue(sampleNode); // ESP32 con ['CONNECTIVITY', 'TCP_CONNECT', 'LIMITED_RECON']

      await expect(
        service.executeTestCase(sampleTestCase.id, {
          nodeId: 'esp32-001',
          vector: 'DNS_CHECK',
          domain: 'internal.service.netguard.local',
        }),
      ).rejects.toThrow(UnprocessableEntityException);

      await expect(
        service.executeTestCase(sampleTestCase.id, {
          nodeId: 'esp32-001',
          vector: 'PCAP',
          durationSeconds: 10,
        }),
      ).rejects.toThrow(UnprocessableEntityException);

      expect(mockPublisher.publish).not.toHaveBeenCalled();
      expect(mockPrisma.testExecution.create).not.toHaveBeenCalled();
    });

    it('rechaza previamente al despacho cuando la sonda Orange Pi se encuentra en estado INACTIVE', async () => {
      mockPrisma.testCase.findUnique.mockResolvedValueOnce(sampleTestCase);
      mockPrisma.esp32Node.findUnique.mockResolvedValueOnce({
        ...sampleOrangePiNode,
        status: NodeStatus.INACTIVE,
      });

      await expect(
        service.executeTestCase(sampleTestCase.id, {
          nodeId: 'opi-edge-01',
          vector: 'DNS_CHECK',
          domain: 'internal.netguard.local',
        }),
      ).rejects.toThrow(ConflictException);

      expect(mockPublisher.publish).not.toHaveBeenCalled();
      expect(mockPrisma.testExecution.create).not.toHaveBeenCalled();
    });

    it('rechaza antes de publicar cuando el destino, servidor DNS, lista de puertos o duración exceden las políticas autorizadas', async () => {
      mockPrisma.testCase.findUnique.mockResolvedValue(sampleTestCase);
      mockPrisma.esp32Node.findUnique.mockResolvedValue(sampleOrangePiNode);
      mockTopologyService.validateTargetAsset.mockResolvedValue(sampleTarget);

      // 1. Servidor DNS externo público (8.8.8.8 fuera de contención Air-Gapped)
      await expect(
        service.executeTestCase(sampleTestCase.id, {
          nodeId: 'opi-edge-01',
          vector: 'DNS_CHECK',
          dnsServer: '8.8.8.8',
          domain: 'internal.netguard.local',
        }),
      ).rejects.toThrow(UnprocessableEntityException);

      // 2. Duración de captura PCAP superior al límite de política (>60s)
      await expect(
        service.executeTestCase(sampleTestCase.id, {
          nodeId: 'opi-edge-01',
          vector: 'PCAP',
          durationSeconds: 120,
        }),
      ).rejects.toThrow(UnprocessableEntityException);

      // 3. Lista de puertos de reconocimiento superior a 64 puertos o con puertos fuera de rango
      const excessivePorts = Array.from({ length: 70 }, (_, idx) => idx + 1);
      await expect(
        service.executeTestCase(sampleTestCase.id, {
          nodeId: 'opi-edge-01',
          vector: 'LIMITED_RECON',
          ports: excessivePorts,
        }),
      ).rejects.toThrow(UnprocessableEntityException);

      expect(mockPublisher.publish).not.toHaveBeenCalled();
    });

    it('despacha exitosamente DNS_CHECK hacia opi-edge-01 ACTIVE cumpliendo audit-command.schema.json y persistiendo estado SENT', async () => {
      const dnsTestCase: TestCase = {
        ...sampleTestCase,
        sourceNodeId: 'opi-edge-01',
        targetId: 'srv-dns-01',
        protocol: 'DNS',
        port: 53,
      };
      mockPrisma.testCase.findUnique.mockResolvedValueOnce(dnsTestCase);
      mockPrisma.esp32Node.findUnique.mockResolvedValueOnce(sampleOrangePiNode);
      mockTopologyService.validateTargetAsset.mockResolvedValueOnce(sampleDnsTarget);
      mockPrisma.testExecution.create.mockResolvedValueOnce({});
      mockPrisma.esp32Node.update.mockResolvedValueOnce({});
      mockPrisma.testExecution.update.mockResolvedValueOnce({});

      const result = await service.executeTestCase(dnsTestCase.id, {
        nodeId: 'opi-edge-01',
        vector: 'DNS_CHECK',
        domain: 'internal.service.netguard.local',
        recordType: 'A',
        timeoutMs: 2500,
      });

      expect(result.status).toBe(ExecutionStatus.SENT);
      expect(result.dispatchStatus).toBe('DISPATCHED');
      expect(result.nodeId).toBe('opi-edge-01');
      expect(result.commandId).toBeDefined();
      expect(result.contractVersion).toBe('1.0.0');
      expect(result.expiresAt).toBeDefined();
      expect(result.command.vector).toBe('DNS_CHECK');
      expect(result.command.protocol).toBe('DNS');
      expect(result.command.port).toBe(53);
      expect(result.command.targetIp).toBe('10.50.20.2');
      expect(result.command.parameters.dnsQuery).toEqual({
        domain: 'internal.service.netguard.local',
        recordType: 'A',
      });

      // Validar que el comando emitido cumple 100% con contracts/commands/audit-command.schema.json
      const isSchemaValid = validateCommandSchema(result.command);
      expect(isSchemaValid).toBe(true);
      expect(validateCommandSchema.errors).toBeNull();

      expect(mockPublisher.publish).toHaveBeenCalledTimes(1);
      expect(mockPublisher.publish).toHaveBeenCalledWith(
        'netguard/nodes/opi-edge-01/command',
        expect.stringContaining('"vector":"DNS_CHECK"') as unknown,
      );
    });

    it('despacha exitosamente LIMITED_RECON y PCAP hacia opi-edge-01 cumpliendo el contrato JSON Schema', async () => {
      mockPrisma.testCase.findUnique.mockResolvedValue(sampleTestCase);
      mockPrisma.esp32Node.findUnique.mockResolvedValue(sampleOrangePiNode);
      mockTopologyService.validateTargetAsset.mockResolvedValue(sampleTarget);
      mockPrisma.testExecution.create.mockResolvedValue({});
      mockPrisma.esp32Node.update.mockResolvedValue({});
      mockPrisma.testExecution.update.mockResolvedValue({});

      const reconResult = await service.executeTestCase(sampleTestCase.id, {
        nodeId: 'opi-edge-01',
        vector: 'LIMITED_RECON',
        ports: [22, 80, 443, 8080],
        timeoutMs: 8000,
      });

      expect(reconResult.command.vector).toBe('LIMITED_RECON');
      expect(reconResult.command.port).toBeNull();
      expect(reconResult.command.parameters.ports).toEqual([22, 80, 443, 8080]);
      expect(validateCommandSchema(reconResult.command)).toBe(true);

      const pcapResult = await service.executeTestCase(sampleTestCase.id, {
        nodeId: 'opi-edge-01',
        vector: 'PCAP',
        durationSeconds: 10,
        maxPackets: 40,
        pcapFilter: 'tcp and port 80',
      });

      expect(pcapResult.command.vector).toBe('PCAP');
      expect(pcapResult.command.parameters.pcapConfig).toEqual({
        interface: 'eth0',
        filter: 'tcp and port 80',
        packetCount: 40,
        snaplen: 1514,
      });
      expect(validateCommandSchema(pcapResult.command)).toBe(true);
    });

    it('verifica utilidades puras del catálogo de capabilities (CAPABILITIES_CATALOG)', () => {
      expect(CAPABILITIES_CATALOG.DNS_CHECK.canonicalCapability).toBe('DNS_CHECK');
      expect(CAPABILITIES_CATALOG.PCAP.maxPackets).toBe(1000);

      const espCheck = isNodeCompatibleWithVector(sampleNode, 'TLS_CHECK');
      expect(espCheck.compatible).toBe(false);

      const opiCheck = isNodeCompatibleWithVector(sampleOrangePiNode, 'TLS_CHECK');
      expect(opiCheck.compatible).toBe(true);

      const badParams = validateVectorParameters('DNS_CHECK', {
        domain: 'bad domain with spaces',
        recordType: 'INVALID_TYPE',
      });
      expect(badParams.valid).toBe(false);
      expect(badParams.errors.length).toBeGreaterThanOrEqual(2);
    });
  });
});
