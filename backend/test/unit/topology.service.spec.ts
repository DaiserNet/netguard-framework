import { TopologyService } from '../../src/modules/topology/topology.service';
import type { PrismaService } from '../../src/shared/infrastructure/persistence/prisma.service';
import type { NodesService } from '../../src/modules/nodes/nodes.service';
import {
  AirGappedContainmentError,
  DuplicateTopologyError,
  InvalidTopologyError,
  TopologyReferenceNotFoundError,
} from '../../src/modules/topology/domain/topology.errors';
import { NodeStatus, NodeType, type Esp32Node, type NetworkSegment, type NetworkAsset } from '../../src/generated/prisma/client';

describe('TopologyService (NE-17 / HU-006, NE-31 / Filtro de Contención Air-Gapped)', () => {
  let service: TopologyService;
  let mockPrisma: {
    networkSegment: {
      findFirst: jest.Mock;
      findUnique: jest.Mock;
      findMany: jest.Mock;
      create: jest.Mock;
    };
    networkAsset: {
      findUnique: jest.Mock;
      findMany: jest.Mock;
      create: jest.Mock;
    };
    topologyEdge: {
      findUnique: jest.Mock;
      findMany: jest.Mock;
      create: jest.Mock;
    };
    esp32Node: {
      findUnique: jest.Mock;
    };
  };
  let mockNodesService: {
    findAll: jest.Mock;
  };

  const sampleSegment: NetworkSegment = {
    id: 'seg-lab-01',
    name: 'Laboratorio B - Sondas',
    cidr: '192.168.10.0/24',
    type: 'LAB',
  };

  const sampleAsset: NetworkAsset = {
    id: 'asset-web-01',
    name: 'Servidor Web Nginx',
    type: 'WEB_SERVER',
    ip: '192.168.10.50',
    segmentId: 'seg-lab-01',
  };

  const sampleNode: Esp32Node = {
    nodeId: 'esp32-001',
    nodeType: NodeType.ESP32,
    capabilities: ['CONNECTIVITY', 'TCP_CONNECT', 'LIMITED_RECON'],
    architecture: 'xtensa',
    firmwareVersion: '1.0.0',
    ip: '192.168.10.15',
    logicalSegment: 'seg-lab-01',
    status: NodeStatus.ACTIVE,
    lastActivityAt: new Date('2026-10-29T12:00:00Z'),
    errorReason: null,
    registeredAt: new Date('2026-10-29T12:00:00Z'),
    createdAt: new Date('2026-10-29T12:00:00Z'),
    updatedAt: new Date('2026-10-29T12:00:00Z'),
  };

  beforeEach(() => {
    mockPrisma = {
      networkSegment: {
        findFirst: jest.fn(),
        findUnique: jest.fn(),
        findMany: jest.fn(),
        create: jest.fn(),
      },
      networkAsset: {
        findUnique: jest.fn(),
        findMany: jest.fn(),
        create: jest.fn(),
      },
      topologyEdge: {
        findUnique: jest.fn(),
        findMany: jest.fn(),
        create: jest.fn(),
      },
      esp32Node: {
        findUnique: jest.fn(),
      },
    };

    mockNodesService = {
      findAll: jest.fn().mockResolvedValue([sampleNode]),
    };

    service = new TopologyService(
      mockPrisma as unknown as PrismaService,
      mockNodesService as unknown as NodesService,
    );
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  // ---------------------------------------------------------------------------
  // 1. SEGMENTOS DE RED Y VALIDACIÓN CIDR / AIR-GAPPED
  // ---------------------------------------------------------------------------
  describe('createSegment', () => {
    it('crea un segmento de red válido dentro del espacio privado Air-Gapped', async () => {
      mockPrisma.networkSegment.findFirst.mockResolvedValueOnce(null);
      mockPrisma.networkSegment.create.mockResolvedValueOnce(sampleSegment);

      const result = await service.createSegment({
        id: 'seg-lab-01',
        name: 'Laboratorio B - Sondas',
        cidr: '192.168.10.0/24',
        type: 'LAB',
      });

      expect(result).toEqual(sampleSegment);
      expect(mockPrisma.networkSegment.create).toHaveBeenCalledWith({
        data: {
          id: 'seg-lab-01',
          name: 'Laboratorio B - Sondas',
          cidr: '192.168.10.0/24',
          type: 'LAB',
        },
      });
    });

    it('rechaza bloques CIDR con formato sintáctico inválido', async () => {
      mockPrisma.networkSegment.findFirst.mockResolvedValueOnce(null);

      await expect(
        service.createSegment({
          id: 'seg-bad',
          name: 'Segmento Invalido',
          cidr: 'formato-no-valido',
        }),
      ).rejects.toThrow(InvalidTopologyError);
    });

    it('bloquea segmentos con direccionamiento público fuera del laboratorio Air-Gapped', async () => {
      mockPrisma.networkSegment.findFirst.mockResolvedValueOnce(null);

      await expect(
        service.createSegment({
          id: 'seg-publico',
          name: 'Segmento Internet Pública',
          cidr: '8.8.8.0/24', // IP pública de Google
        }),
      ).rejects.toThrow(AirGappedContainmentError);
    });

    it('rechaza segmentos duplicados por ID o por nombre', async () => {
      mockPrisma.networkSegment.findFirst.mockResolvedValueOnce(sampleSegment);

      await expect(
        service.createSegment({
          id: 'seg-lab-01',
          name: 'Otro Nombre',
        }),
      ).rejects.toThrow(DuplicateTopologyError);
    });
  });

  // ---------------------------------------------------------------------------
  // 2. ACTIVOS DE RED Y VALIDACIÓN DE PERTENENCIA AL SEGMENTO
  // ---------------------------------------------------------------------------
  describe('createAsset', () => {
    it('crea un activo cuando el segmento existe y la IP pertenece al CIDR', async () => {
      mockPrisma.networkAsset.findUnique.mockResolvedValueOnce(null);
      mockPrisma.networkSegment.findUnique.mockResolvedValueOnce(sampleSegment);
      mockPrisma.networkAsset.create.mockResolvedValueOnce(sampleAsset);

      const result = await service.createAsset({
        id: 'asset-web-01',
        name: 'Servidor Web Nginx',
        type: 'WEB_SERVER',
        ip: '192.168.10.50',
        segmentId: 'seg-lab-01',
      });

      expect(result).toEqual(sampleAsset);
    });

    it('rechaza activos cuyo segmento no existe en la base de datos', async () => {
      mockPrisma.networkAsset.findUnique.mockResolvedValueOnce(null);
      mockPrisma.networkSegment.findUnique.mockResolvedValueOnce(null);

      await expect(
        service.createAsset({
          id: 'asset-huerfano',
          name: 'Activo Huérfano',
          type: 'SERVER',
          segmentId: 'seg-inexistente',
        }),
      ).rejects.toThrow(TopologyReferenceNotFoundError);
    });

    it('rechaza activos cuya IP no coincide con el CIDR del segmento asignado', async () => {
      mockPrisma.networkAsset.findUnique.mockResolvedValueOnce(null);
      mockPrisma.networkSegment.findUnique.mockResolvedValueOnce(sampleSegment); // 192.168.10.0/24

      await expect(
        service.createAsset({
          id: 'asset-desalineado',
          name: 'Servidor en IP ajena',
          type: 'SERVER',
          ip: '10.0.0.99', // IP privada pero de otro segmento
          segmentId: 'seg-lab-01',
        }),
      ).rejects.toThrow(AirGappedContainmentError);
    });

    it('bloquea IPs públicas de Internet en activos (filtro Air-Gapped)', async () => {
      mockPrisma.networkAsset.findUnique.mockResolvedValueOnce(null);
      mockPrisma.networkSegment.findUnique.mockResolvedValueOnce({
        ...sampleSegment,
        cidr: null, // Segmento sin restricción CIDR
      });

      await expect(
        service.createAsset({
          id: 'asset-publico',
          name: 'Servidor Público Prohibido',
          type: 'SERVER',
          ip: '1.1.1.1', // Cloudflare DNS público
          segmentId: 'seg-lab-01',
        }),
      ).rejects.toThrow(AirGappedContainmentError);
    });
  });

  // ---------------------------------------------------------------------------
  // 3. RESOLUCIÓN DE OBJETIVOS (PREVENCIÓN DE DEFICIENCIA 2)
  // ---------------------------------------------------------------------------
  describe('validateTargetAsset (Resolución de Objetivos Declarados)', () => {
    it('resuelve y valida un objetivo existente con su segmento', async () => {
      mockPrisma.networkAsset.findUnique.mockResolvedValueOnce(sampleAsset);

      const target = await service.validateTargetAsset('asset-web-01');

      expect(target).toEqual(sampleAsset);
      expect(target.ip).toBe('192.168.10.50');
    });

    it('rechaza categóricamente objetivos no declarados en el inventario', async () => {
      mockPrisma.networkAsset.findUnique.mockResolvedValueOnce(null);

      await expect(service.validateTargetAsset('objetivo-fantasma')).rejects.toThrow(
        TopologyReferenceNotFoundError,
      );
    });

    it('rechaza strings vacíos como objetivo', async () => {
      await expect(service.validateTargetAsset('   ')).rejects.toThrow(InvalidTopologyError);
    });
  });

  // ---------------------------------------------------------------------------
  // 4. ENLACES TOPOLÓGICOS (TOPOLOGY EDGES)
  // ---------------------------------------------------------------------------
  describe('createEdge', () => {
    it('crea un enlace válido entre dos recursos existentes', async () => {
      mockPrisma.networkSegment.findUnique.mockResolvedValueOnce(sampleSegment);
      mockPrisma.networkAsset.findUnique.mockResolvedValueOnce(sampleAsset);
      mockPrisma.topologyEdge.create.mockResolvedValueOnce({
        id: 'edge-001',
        sourceSegmentId: 'seg-lab-01',
        targetAssetId: 'asset-web-01',
        relation: 'CONTAINS',
      });

      const edge = await service.createEdge({
        source: { id: 'seg-lab-01', kind: 'SEGMENT' },
        target: { id: 'asset-web-01', kind: 'ASSET' },
        relation: 'CONTAINS',
      });

      expect(edge.source).toBe('SEGMENT:seg-lab-01');
      expect(edge.target).toBe('ASSET:asset-web-01');
      expect(edge.relation).toBe('CONTAINS');
    });

    it('rechaza auto-enlaces sobre el mismo recurso', async () => {
      await expect(
        service.createEdge({
          source: { id: 'seg-lab-01', kind: 'SEGMENT' },
          target: { id: 'seg-lab-01', kind: 'SEGMENT' },
          relation: 'LOOP',
        }),
      ).rejects.toThrow(InvalidTopologyError);
    });

    it('rechaza enlaces con extremos que no existen', async () => {
      mockPrisma.networkSegment.findUnique.mockResolvedValueOnce(null);

      await expect(
        service.createEdge({
          source: { id: 'seg-fantasma', kind: 'SEGMENT' },
          target: { id: 'asset-web-01', kind: 'ASSET' },
          relation: 'ROUTES_TO',
        }),
      ).rejects.toThrow(TopologyReferenceNotFoundError);
    });
  });

  // ---------------------------------------------------------------------------
  // 5. COMPOSICIÓN DEL GRAFO UNIFICADO
  // ---------------------------------------------------------------------------
  describe('getTopologyGraph', () => {
    it('genera el grafo unificado integrando segmentos, activos y sondas físicas', async () => {
      mockPrisma.networkSegment.findMany.mockResolvedValueOnce([sampleSegment]);
      mockPrisma.networkAsset.findMany.mockResolvedValueOnce([sampleAsset]);
      mockPrisma.topologyEdge.findMany.mockResolvedValueOnce([
        {
          id: 'edge-uuid-1',
          sourceSegmentId: 'seg-lab-01',
          sourceAssetId: null,
          sourceNodeId: null,
          targetSegmentId: null,
          targetAssetId: 'asset-web-01',
          targetNodeId: null,
          relation: 'CONTAINS',
        },
      ]);
      mockNodesService.findAll.mockResolvedValueOnce([sampleNode]);

      const graph = await service.getTopologyGraph();

      // Debe incluir 3 nodos: 1 segmento, 1 activo, 1 ESP32
      expect(graph.nodes).toHaveLength(3);
      expect(graph.nodes.find((n) => n.id === 'SEGMENT:seg-lab-01')).toBeDefined();
      expect(graph.nodes.find((n) => n.id === 'ASSET:asset-web-01')).toBeDefined();
      expect(graph.nodes.find((n) => n.id === 'ESP32:esp32-001')).toBeDefined();

      // El ESP32 debe tener su parent segmentId asociado al nodo compuesto
      const esp32Node = graph.nodes.find((n) => n.id === 'ESP32:esp32-001');
      expect(esp32Node?.segmentId).toBe('SEGMENT:seg-lab-01');

      // Debe mapear el enlace
      expect(graph.edges).toHaveLength(1);
      expect(graph.edges[0]).toEqual({
        id: 'edge-uuid-1',
        source: 'SEGMENT:seg-lab-01',
        target: 'ASSET:asset-web-01',
        relation: 'CONTAINS',
      });
    });
  });
});
