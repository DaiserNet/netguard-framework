import { BadRequestException, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NodesService } from '../../src/modules/nodes/nodes.service';
import { NodesScheduler } from '../../src/modules/nodes/nodes.scheduler';
import type { AuditEventsGateway } from '../../src/modules/events/audit-events.gateway';
import { NodeStatus, NodeType, type Esp32Node } from '../../src/generated/prisma/client';
import type { PrismaService } from '../../src/shared/infrastructure/persistence/prisma.service';
import type { MessageSubscriberPort } from '../../src/shared/application/ports/message-subscriber.port';
import { Environment } from '../../src/config/environment';

describe('NodesService (NE-30 / HU-003, NE-21 / HU-005, NE-52, BE-02, BE-03 / NE-74)', () => {
  let service: NodesService;
  let scheduler: NodesScheduler;
  let mockPrisma: {
    esp32Node: {
      upsert: jest.Mock;
      findMany: jest.Mock;
      findUnique: jest.Mock;
      update: jest.Mock;
      updateMany: jest.Mock;
    };
  };
  let mockConfig: Partial<ConfigService<Environment, true>>;
  let mockSubscriber: Partial<MessageSubscriberPort>;
  let mockEventsGateway: {
    emitNodeStatus: jest.Mock;
    emitNodeStatusChanged: jest.Mock;
  };

  const sampleNode: Esp32Node = {
    nodeId: 'node-esp32-01',
    nodeType: NodeType.ESP32,
    capabilities: ['CONNECTIVITY', 'TCP_CONNECT', 'LIMITED_RECON'],
    architecture: 'xtensa',
    firmwareVersion: '1.0.0',
    ip: '192.168.1.50',
    logicalSegment: 'VLAN-10-OPERACIONES',
    status: NodeStatus.ACTIVE,
    lastActivityAt: new Date('2026-10-28T12:00:00Z'),
    errorReason: null,
    registeredAt: new Date('2026-10-28T12:00:00Z'),
    createdAt: new Date('2026-10-28T12:00:00Z'),
    updatedAt: new Date('2026-10-28T12:00:00Z'),
  };

  const sampleOrangePiNode: Esp32Node = {
    nodeId: 'edge-opi-users-01',
    nodeType: NodeType.ORANGE_PI,
    capabilities: ['TCP_CONNECT', 'TCP_PORT_CHECK', 'LIMITED_RECON', 'DNS_CHECK', 'TLS_CHECK', 'PCAP'],
    architecture: 'arm64',
    firmwareVersion: '2.0.0-edge',
    ip: '10.50.10.50',
    logicalSegment: 'USERS',
    status: NodeStatus.ACTIVE,
    lastActivityAt: new Date('2026-11-15T00:00:00Z'),
    errorReason: null,
    registeredAt: new Date('2026-11-15T00:00:00Z'),
    createdAt: new Date('2026-11-15T00:00:00Z'),
    updatedAt: new Date('2026-11-15T00:00:00Z'),
  };

  beforeEach(() => {
    mockPrisma = {
      esp32Node: {
        upsert: jest.fn(),
        findMany: jest.fn(),
        findUnique: jest.fn(),
        update: jest.fn(),
        updateMany: jest.fn(),
      },
    };
    mockConfig = {
      get: jest.fn((key: string) => {
        if (key === 'NODE_HEARTBEAT_TIMEOUT_MS') return 15000;
        return undefined;
      }),
    };
    mockSubscriber = {
      subscribe: jest.fn().mockResolvedValue(undefined),
      unsubscribe: jest.fn().mockResolvedValue(undefined),
    };
    mockEventsGateway = {
      emitNodeStatus: jest.fn(),
      emitNodeStatusChanged: jest.fn(),
    };
    service = new NodesService(
      mockPrisma as unknown as PrismaService,
      mockConfig as ConfigService<Environment, true>,
      mockSubscriber as MessageSubscriberPort,
      mockEventsGateway as unknown as AuditEventsGateway,
    );
    scheduler = new NodesScheduler(service);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe('Registro e Idempotencia (NE-30 / HU-003)', () => {
    it('registra una nueva sonda física mediante upsert y estado inicial ACTIVE', async () => {
      mockPrisma.esp32Node.upsert.mockResolvedValueOnce(sampleNode);

      const dto = {
        nodeId: 'node-esp32-01',
        firmwareVersion: '1.0.0',
        ipAddress: '192.168.1.50',
        logicalSegment: 'VLAN-10-OPERACIONES',
      };

      const result = await service.register(dto);

      expect(result).toEqual(sampleNode);
      expect(mockPrisma.esp32Node.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { nodeId: 'node-esp32-01' },
          create: expect.objectContaining({
            nodeId: 'node-esp32-01',
            firmwareVersion: '1.0.0',
            ip: '192.168.1.50',
            logicalSegment: 'VLAN-10-OPERACIONES',
            status: NodeStatus.ACTIVE,
            nodeType: NodeType.ESP32,
            architecture: 'xtensa',
          }) as unknown,
          update: expect.objectContaining({
            firmwareVersion: '1.0.0',
            ip: '192.168.1.50',
            logicalSegment: 'VLAN-10-OPERACIONES',
            status: NodeStatus.ACTIVE,
            nodeType: NodeType.ESP32,
            architecture: 'xtensa',
          }) as unknown,
        }) as unknown,
      );
    });

    it('actualiza datos y reestablece ACTIVE al reconectarse sin duplicar registros', async () => {
      const updatedNode = { ...sampleNode, firmwareVersion: '1.0.1' };
      mockPrisma.esp32Node.upsert.mockResolvedValueOnce(updatedNode);

      const dto = {
        nodeId: 'node-esp32-01',
        firmwareVersion: '1.0.1',
        ipAddress: '192.168.1.50',
        logicalSegment: 'VLAN-10-OPERACIONES',
      };

      const result = await service.register(dto);

      expect(result.firmwareVersion).toBe('1.0.1');
      expect(mockPrisma.esp32Node.upsert).toHaveBeenCalledTimes(1);
    });
  });

  describe('Extensión para Nodos Orange Pi y Sondas Heterogéneas (BE-02)', () => {
    it('preserva capabilities vacias explicitas al crear o actualizar un nodo de solo presencia', async () => {
      const presenceOnlyNode = { ...sampleOrangePiNode, capabilities: [] };
      mockPrisma.esp32Node.upsert.mockResolvedValueOnce(presenceOnlyNode);

      const result = await service.register({
        nodeId: sampleOrangePiNode.nodeId,
        nodeType: NodeType.ORANGE_PI,
        firmwareVersion: sampleOrangePiNode.firmwareVersion,
        ipAddress: sampleOrangePiNode.ip,
        logicalSegment: sampleOrangePiNode.logicalSegment,
        architecture: 'arm64',
        capabilities: [],
      });

      expect(result.capabilities).toEqual([]);
      expect(mockPrisma.esp32Node.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          create: expect.objectContaining({ capabilities: [] }) as unknown,
          update: expect.objectContaining({ capabilities: [] }) as unknown,
        }) as unknown,
      );
    });

    it('registra un nodo Orange Pi Zero 3 con capabilities completas y arquitectura arm64', async () => {
      mockPrisma.esp32Node.upsert.mockResolvedValueOnce(sampleOrangePiNode);

      const dto = {
        nodeId: 'edge-opi-users-01',
        nodeType: NodeType.ORANGE_PI,
        firmwareVersion: '2.0.0-edge',
        ipAddress: '10.50.10.50',
        logicalSegment: 'USERS',
        capabilities: ['TCP_CONNECT', 'TCP_PORT_CHECK', 'LIMITED_RECON', 'DNS_CHECK', 'TLS_CHECK', 'PCAP'],
        architecture: 'arm64',
      };

      const result = await service.register(dto);

      expect(result).toEqual(sampleOrangePiNode);
      expect(mockPrisma.esp32Node.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { nodeId: 'edge-opi-users-01' },
          create: expect.objectContaining({
            nodeId: 'edge-opi-users-01',
            nodeType: NodeType.ORANGE_PI,
            architecture: 'arm64',
            capabilities: ['TCP_CONNECT', 'TCP_PORT_CHECK', 'LIMITED_RECON', 'DNS_CHECK', 'TLS_CHECK', 'PCAP'],
            status: NodeStatus.ACTIVE,
          }) as unknown,
          update: expect.objectContaining({
            nodeType: NodeType.ORANGE_PI,
            architecture: 'arm64',
            capabilities: ['TCP_CONNECT', 'TCP_PORT_CHECK', 'LIMITED_RECON', 'DNS_CHECK', 'TLS_CHECK', 'PCAP'],
            status: NodeStatus.ACTIVE,
          }) as unknown,
        }) as unknown,
      );
    });

    it('asigna capacidades por defecto de Edge cuando Orange Pi no especifica capabilities', async () => {
      mockPrisma.esp32Node.upsert.mockResolvedValueOnce(sampleOrangePiNode);

      const dto = {
        nodeId: 'edge-opi-users-01',
        nodeType: NodeType.ORANGE_PI,
        firmwareVersion: '2.0.0-edge',
        ipAddress: '10.50.10.50',
        logicalSegment: 'USERS',
      };

      await service.register(dto);

      expect(mockPrisma.esp32Node.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          create: expect.objectContaining({
            nodeType: NodeType.ORANGE_PI,
            capabilities: ['TCP_CONNECT', 'TCP_PORT_CHECK', 'LIMITED_RECON', 'DNS_CHECK', 'TLS_CHECK', 'PCAP'],
            architecture: 'arm64',
          }) as unknown,
        }) as unknown,
      );
    });

    it('preserva retrocompatibilidad con ESP32 asignando NodeType.ESP32 y capacidades básicas', async () => {
      mockPrisma.esp32Node.upsert.mockResolvedValueOnce(sampleNode);

      const legacyDto = {
        nodeId: 'esp32-legacy-01',
        firmwareVersion: '1.2.0',
        ipAddress: '10.50.10.15',
        logicalSegment: 'USERS',
      };

      await service.register(legacyDto);

      expect(mockPrisma.esp32Node.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          create: expect.objectContaining({
            nodeType: NodeType.ESP32,
            capabilities: ['CONNECTIVITY', 'TCP_CONNECT', 'LIMITED_RECON'],
            architecture: 'xtensa',
          }) as unknown,
        }) as unknown,
      );
    });

    it('rechaza el registro si el segmento lógico solicitado pertenece a red externa o WAN', async () => {
      const invalidDto = {
        nodeId: 'edge-opi-wan-01',
        nodeType: NodeType.ORANGE_PI,
        firmwareVersion: '2.0.0-edge',
        ipAddress: '10.50.10.50',
        logicalSegment: 'WAN',
      };

      await expect(service.register(invalidDto)).rejects.toThrow(BadRequestException);
      expect(mockPrisma.esp32Node.upsert).not.toHaveBeenCalled();
    });

    it('rechaza el registro si el segmento lógico está vacío o en blanco', async () => {
      const invalidDto = {
        nodeId: 'edge-opi-empty-01',
        nodeType: NodeType.ORANGE_PI,
        firmwareVersion: '2.0.0-edge',
        ipAddress: '10.50.10.50',
        logicalSegment: '   ',
      };

      await expect(service.register(invalidDto)).rejects.toThrow(BadRequestException);
      expect(mockPrisma.esp32Node.upsert).not.toHaveBeenCalled();
    });
  });

  describe('Consulta de Inventario y Detalle', () => {
    it('retorna la lista completa de sondas registradas', async () => {
      mockPrisma.esp32Node.findMany.mockResolvedValueOnce([sampleNode]);

      const nodes = await service.findAll();

      expect(nodes).toEqual([sampleNode]);
      expect(mockPrisma.esp32Node.findMany).toHaveBeenCalledWith({
        orderBy: { nodeId: 'asc' },
      });
    });

    it('retorna la sonda solicitada por su identificador único', async () => {
      mockPrisma.esp32Node.findUnique.mockResolvedValueOnce(sampleNode);

      const node = await service.findById('node-esp32-01');

      expect(node).toEqual(sampleNode);
      expect(mockPrisma.esp32Node.findUnique).toHaveBeenCalledWith({
        where: { nodeId: 'node-esp32-01' },
      });
    });

    it('lanza NotFoundException cuando la sonda no existe', async () => {
      mockPrisma.esp32Node.findUnique.mockResolvedValueOnce(null);

      await expect(service.findById('node-inexistente')).rejects.toThrow(NotFoundException);
    });
  });

  describe('Procesamiento de Heartbeats (NE-21 / NE-52)', () => {
    it('reactiva una sonda en estado INACTIVE al recibir un heartbeat válido', async () => {
      const inactiveNode = { ...sampleNode, status: NodeStatus.INACTIVE };
      mockPrisma.esp32Node.findUnique.mockResolvedValueOnce(inactiveNode);
      mockPrisma.esp32Node.update.mockResolvedValueOnce({ ...sampleNode, status: NodeStatus.ACTIVE });

      const topic = 'netguard/nodes/node-esp32-01/heartbeat';
      const payload = Buffer.from(JSON.stringify({ status: 'ACTIVE' }));

      await service.processHeartbeat(topic, new Uint8Array(payload));

      expect(mockPrisma.esp32Node.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { nodeId: 'node-esp32-01' },
          data: expect.objectContaining({
            status: NodeStatus.ACTIVE,
            errorReason: null,
          }) as unknown,
        }) as unknown,
      );
    });

    it('mantiene el estado EXECUTING durante la recepción periódica de heartbeats', async () => {
      const executingNode = { ...sampleNode, status: NodeStatus.EXECUTING };
      mockPrisma.esp32Node.findUnique.mockResolvedValueOnce(executingNode);
      mockPrisma.esp32Node.update.mockResolvedValueOnce(executingNode);

      const topic = 'netguard/nodes/node-esp32-01/heartbeat';
      const payload = Buffer.from(JSON.stringify({ status: 'EXECUTING' }));

      await service.processHeartbeat(topic, new Uint8Array(payload));

      expect(mockPrisma.esp32Node.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { nodeId: 'node-esp32-01' },
          data: expect.objectContaining({
            status: NodeStatus.EXECUTING,
            errorReason: null,
          }) as unknown,
        }) as unknown,
      );
    });

    it('transiciona a estado ERROR y persiste el motivo al recibir reporte de fallo', async () => {
      mockPrisma.esp32Node.findUnique.mockResolvedValueOnce(sampleNode);
      mockPrisma.esp32Node.update.mockResolvedValueOnce({
        ...sampleNode,
        status: NodeStatus.ERROR,
        errorReason: 'Fallo de socket TCP',
      });

      const topic = 'netguard/nodes/node-esp32-01/heartbeat';
      const payload = Buffer.from(JSON.stringify({ status: 'ERROR', errorReason: 'Fallo de socket TCP' }));

      await service.processHeartbeat(topic, new Uint8Array(payload));

      expect(mockPrisma.esp32Node.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { nodeId: 'node-esp32-01' },
          data: expect.objectContaining({
            status: NodeStatus.ERROR,
            errorReason: 'Fallo de socket TCP',
          }) as unknown,
        }) as unknown,
      );
    });

    it('ignora silenciosamente heartbeats de sondas no registradas en base de datos', async () => {
      mockPrisma.esp32Node.findUnique.mockResolvedValueOnce(null);

      const topic = 'netguard/nodes/node-desconocido/heartbeat';
      const payload = Buffer.from(JSON.stringify({ status: 'ACTIVE' }));

      await service.processHeartbeat(topic, new Uint8Array(payload));

      expect(mockPrisma.esp32Node.update).not.toHaveBeenCalled();
    });
  });

  describe('Detección de Caídas y Timeout (NE-52)', () => {
    it('transiciona sondas ACTIVE o EXECUTING a INACTIVE cuando superan el umbral', async () => {
      mockPrisma.esp32Node.updateMany.mockResolvedValueOnce({ count: 2 });

      const updatedCount = await service.checkInactiveNodes(15000);

      expect(updatedCount).toBe(2);
      expect(mockPrisma.esp32Node.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            status: { in: [NodeStatus.ACTIVE, NodeStatus.EXECUTING] },
            lastActivityAt: expect.any(Object) as unknown,
          }) as unknown,
          data: {
            status: NodeStatus.INACTIVE,
          },
        }) as unknown,
      );
    });

    it('utiliza el valor configurado en environment cuando no se provee argumento', async () => {
      mockPrisma.esp32Node.updateMany.mockResolvedValueOnce({ count: 0 });

      await service.checkInactiveNodes();

      expect(mockConfig.get).toHaveBeenCalledWith('NODE_HEARTBEAT_TIMEOUT_MS', { infer: true });
      expect(mockPrisma.esp32Node.updateMany).toHaveBeenCalledTimes(1);
    });
  });

  describe('Ciclo de Vida del Módulo', () => {
    it('suscribe al tópico wildcard de heartbeats durante onModuleInit', async () => {
      await service.onModuleInit();

      expect(mockSubscriber.subscribe).toHaveBeenCalledWith(
        'netguard/nodes/+/heartbeat',
        expect.any(Function) as unknown,
      );
    });
  });

  describe('Ingesta de Heartbeats Multi-Sonda y Watchdog Edge (BE-03 / NE-74)', () => {
    it('procesa un heartbeat válido de ORANGE_PI con métricas Edge (cpuUsagePercent, memoryUsedBytes, temperatureCelsius, uptimeMs)', async () => {
      mockPrisma.esp32Node.findUnique.mockResolvedValueOnce(sampleOrangePiNode);
      mockPrisma.esp32Node.update.mockResolvedValueOnce({
        ...sampleOrangePiNode,
        firmwareVersion: '2.1.0-edge',
      });

      const topic = 'netguard/nodes/edge-opi-users-01/heartbeat';
      const payload = Buffer.from(
        JSON.stringify({
          nodeId: 'edge-opi-users-01',
          firmwareVersion: '2.1.0-edge',
          status: 'ACTIVE',
          timestamp: '2026-11-15T10:15:32.000Z',
          uptimeMs: 86400000,
          metrics: {
            cpuUsagePercent: 4.5,
            memoryUsedBytes: 134217728,
            memoryTotalBytes: 1073741824,
            temperatureCelsius: 42.1,
          },
        }),
      );

      await service.processHeartbeat(topic, new Uint8Array(payload));

      expect(mockPrisma.esp32Node.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { nodeId: 'edge-opi-users-01' },
          data: expect.objectContaining({
            status: NodeStatus.ACTIVE,
            errorReason: null,
            firmwareVersion: '2.1.0-edge',
            lastActivityAt: expect.any(Date) as unknown,
          }) as unknown,
        }) as unknown,
      );
    });

    it('preserva retrocompatibilidad con heartbeat clásico de ESP32 con métrica freeHeapBytes', async () => {
      mockPrisma.esp32Node.findUnique.mockResolvedValueOnce(sampleNode);
      mockPrisma.esp32Node.update.mockResolvedValueOnce(sampleNode);

      const topic = 'netguard/nodes/node-esp32-01/heartbeat';
      const payload = Buffer.from(
        JSON.stringify({
          nodeId: 'node-esp32-01',
          firmwareVersion: '1.2.0',
          status: 'ACTIVE',
          timestamp: '2026-11-15T10:15:30.000Z',
          uptimeMs: 3600000,
          metrics: {
            freeHeapBytes: 194560,
          },
        }),
      );

      await service.processHeartbeat(topic, new Uint8Array(payload));

      expect(mockPrisma.esp32Node.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { nodeId: 'node-esp32-01' },
          data: expect.objectContaining({
            status: NodeStatus.ACTIVE,
            errorReason: null,
            firmwareVersion: '1.2.0',
            lastActivityAt: expect.any(Date) as unknown,
          }) as unknown,
        }) as unknown,
      );
    });

    it('reactiva una sonda ORANGE_PI de INACTIVE a ACTIVE y emite evento WebSocket con nodeType y capabilities', async () => {
      const inactiveOpi: Esp32Node = { ...sampleOrangePiNode, status: NodeStatus.INACTIVE };
      const reactivatedOpi: Esp32Node = { ...sampleOrangePiNode, status: NodeStatus.ACTIVE };
      mockPrisma.esp32Node.findUnique.mockResolvedValueOnce(inactiveOpi);
      mockPrisma.esp32Node.update.mockResolvedValueOnce(reactivatedOpi);

      const topic = 'netguard/nodes/edge-opi-users-01/heartbeat';
      const payload = Buffer.from(
        JSON.stringify({
          nodeId: 'edge-opi-users-01',
          status: 'ACTIVE',
          uptimeMs: 120000,
          metrics: {
            cpuUsagePercent: 12.3,
            memoryUsedBytes: 268435456,
            temperatureCelsius: 44.5,
          },
        }),
      );

      await service.processHeartbeat(topic, new Uint8Array(payload));

      expect(mockPrisma.esp32Node.update).toHaveBeenCalledTimes(1);
      expect(mockEventsGateway.emitNodeStatus).toHaveBeenCalledTimes(1);
      expect(mockEventsGateway.emitNodeStatus).toHaveBeenCalledWith(
        expect.objectContaining({
          nodeId: 'edge-opi-users-01',
          status: NodeStatus.ACTIVE,
          previousStatus: NodeStatus.INACTIVE,
          nodeType: NodeType.ORANGE_PI,
          capabilities: sampleOrangePiNode.capabilities,
          lastActivityAt: expect.any(String) as unknown,
        }),
      );
    });

    it('garantiza idempotencia ante heartbeats repetidos en estado ACTIVE sin emitir eventos de estado duplicados', async () => {
      mockPrisma.esp32Node.findUnique.mockResolvedValue(sampleOrangePiNode);
      mockPrisma.esp32Node.update.mockResolvedValue(sampleOrangePiNode);

      const topic = 'netguard/nodes/edge-opi-users-01/heartbeat';
      const payload = Buffer.from(
        JSON.stringify({
          nodeId: 'edge-opi-users-01',
          status: 'ACTIVE',
          uptimeMs: 90000,
        }),
      );

      await service.processHeartbeat(topic, new Uint8Array(payload));
      await service.processHeartbeat(topic, new Uint8Array(payload));

      expect(mockPrisma.esp32Node.update).toHaveBeenCalledTimes(2);
      expect(mockEventsGateway.emitNodeStatus).not.toHaveBeenCalled();
    });

    it('rechaza payloads de heartbeat malformados o con métricas/estado inválidos sin tumbar el consumidor MQTT', async () => {
      const topic = 'netguard/nodes/edge-opi-users-01/heartbeat';

      // 1. JSON truncado / corrupto
      await expect(
        service.processHeartbeat(topic, new Uint8Array(Buffer.from('{malformed-json'))),
      ).resolves.toBeUndefined();

      // 2. Estado no perteneciente al contrato y uptime negativo
      await expect(
        service.processHeartbeat(
          topic,
          new Uint8Array(
            Buffer.from(
              JSON.stringify({
                nodeId: 'edge-opi-users-01',
                status: 'RUNNING_FAST',
                uptimeMs: -500,
              }),
            ),
          ),
        ),
      ).resolves.toBeUndefined();

      // 3. Discrepancia de nodeId entre tópico y payload
      await expect(
        service.processHeartbeat(
          topic,
          new Uint8Array(
            Buffer.from(
              JSON.stringify({
                nodeId: 'otra-sonda-distinta',
                status: 'ACTIVE',
              }),
            ),
          ),
        ),
      ).resolves.toBeUndefined();

      expect(mockPrisma.esp32Node.findUnique).not.toHaveBeenCalled();
      expect(mockPrisma.esp32Node.update).not.toHaveBeenCalled();
    });

    it('simula el watchdog (>15s de inactividad): transiciona automáticamente ACTIVE -> INACTIVE y emite evento WebSocket', async () => {
      const staleOrangePi: Esp32Node = {
        ...sampleOrangePiNode,
        status: NodeStatus.ACTIVE,
        lastActivityAt: new Date(Date.now() - 20000),
      };
      mockPrisma.esp32Node.findMany.mockResolvedValueOnce([staleOrangePi]);
      mockPrisma.esp32Node.updateMany.mockResolvedValueOnce({ count: 1 });

      const transitionedCount = await scheduler.handleWatchdogTick();

      expect(transitionedCount).toBe(1);
      expect(mockPrisma.esp32Node.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            status: { in: [NodeStatus.ACTIVE, NodeStatus.EXECUTING] },
            lastActivityAt: expect.any(Object) as unknown,
          }) as unknown,
          data: { status: NodeStatus.INACTIVE },
        }) as unknown,
      );
      expect(mockEventsGateway.emitNodeStatus).toHaveBeenCalledTimes(1);
      expect(mockEventsGateway.emitNodeStatus).toHaveBeenCalledWith(
        expect.objectContaining({
          nodeId: 'edge-opi-users-01',
          status: NodeStatus.INACTIVE,
          previousStatus: NodeStatus.ACTIVE,
          nodeType: NodeType.ORANGE_PI,
          capabilities: sampleOrangePiNode.capabilities,
          lastActivityAt: staleOrangePi.lastActivityAt.toISOString(),
        }),
      );
    });
  });
});
