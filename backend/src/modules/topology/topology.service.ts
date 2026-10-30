import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../shared/infrastructure/persistence/prisma.service';
import { NodesService } from '../nodes/nodes.service';
import type { NetworkSegment, NetworkAsset } from '../../generated/prisma/client';
import { CreateSegmentDto } from './dto/create-segment.dto';
import { CreateAssetDto } from './dto/create-asset.dto';
import { CreateEdgeDto, type TopologyKind } from './dto/create-edge.dto';
import type { TopologyGraphResponse, TopologyNodeResponse, TopologyEdgeResponse } from './dto/topology-graph.dto';
import {
  AirGappedContainmentError,
  DuplicateTopologyError,
  InvalidTopologyError,
  TopologyReferenceNotFoundError,
} from './domain/topology.errors';
import {
  isIpInCidr,
  isValidCidr,
  isValidIpv4,
  validateAirGappedContainment,
} from './helpers/cidr.helper';

export function toGraphId(kind: TopologyKind, id: string): string {
  return `${kind}:${id}`;
}

@Injectable()
export class TopologyService {
  private readonly logger = new Logger(TopologyService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly nodesService: NodesService,
  ) {}

  // ---------------------------------------------------------------------------
  // 1. GESTIÓN DE SEGMENTOS DE RED (VLANs / ZONAS AIR-GAPPED)
  // ---------------------------------------------------------------------------

  async createSegment(dto: CreateSegmentDto): Promise<NetworkSegment> {
    const existing = await this.prisma.networkSegment.findFirst({
      where: {
        OR: [{ id: dto.id }, { name: dto.name }],
      },
    });

    if (existing) {
      throw new DuplicateTopologyError(
        `El segmento con identificador '${dto.id}' o nombre '${dto.name}' ya existe en la topología`,
      );
    }

    if (dto.cidr) {
      if (!isValidCidr(dto.cidr)) {
        throw new InvalidTopologyError(`El bloque CIDR '${dto.cidr}' no tiene un formato IPv4 válido (ej: 192.168.10.0/24)`);
      }
      const [networkIp] = dto.cidr.split('/');
      validateAirGappedContainment(networkIp);
    }

    return this.prisma.networkSegment.create({
      data: {
        id: dto.id.trim(),
        name: dto.name.trim(),
        cidr: dto.cidr ? dto.cidr.trim() : null,
        type: dto.type ? dto.type.trim() : null,
      },
    });
  }

  async findAllSegments(): Promise<NetworkSegment[]> {
    return this.prisma.networkSegment.findMany({
      orderBy: { name: 'asc' },
    });
  }

  async findSegmentById(id: string): Promise<NetworkSegment | null> {
    return this.prisma.networkSegment.findUnique({
      where: { id },
    });
  }

  // ---------------------------------------------------------------------------
  // 2. GESTIÓN DE ACTIVOS OBJETIVO DE AUDITORÍA (NETWORK ASSETS)
  // ---------------------------------------------------------------------------

  async createAsset(dto: CreateAssetDto): Promise<NetworkAsset> {
    const existing = await this.prisma.networkAsset.findUnique({
      where: { id: dto.id },
    });

    if (existing) {
      throw new DuplicateTopologyError(`El activo de red con ID '${dto.id}' ya existe en la topología`);
    }

    const segment = await this.prisma.networkSegment.findUnique({
      where: { id: dto.segmentId },
    });

    if (!segment) {
      throw new TopologyReferenceNotFoundError(
        `El segmento '${dto.segmentId}' asociado al activo no existe en la topología`,
      );
    }

    if (dto.ip) {
      validateAirGappedContainment(dto.ip);

      if (segment.cidr && !isIpInCidr(dto.ip, segment.cidr)) {
        throw new AirGappedContainmentError(
          `Violación de Política de Red: La IP '${dto.ip}' no pertenece al bloque CIDR '${segment.cidr}' configurado en el segmento '${segment.name}'`,
        );
      }
    }

    return this.prisma.networkAsset.create({
      data: {
        id: dto.id.trim(),
        name: dto.name.trim(),
        type: dto.type.trim(),
        ip: dto.ip ? dto.ip.trim() : null,
        segmentId: dto.segmentId.trim(),
      },
    });
  }

  async findAllAssets(): Promise<NetworkAsset[]> {
    return this.prisma.networkAsset.findMany({
      include: { segment: true },
      orderBy: { name: 'asc' },
    });
  }

  async findAssetById(id: string): Promise<NetworkAsset | null> {
    return this.prisma.networkAsset.findUnique({
      where: { id },
      include: { segment: true },
    });
  }

  // ---------------------------------------------------------------------------
  // 3. RESOLUCIÓN DE OBJETIVOS DE AUDITORÍA (PREVENCIÓN DEFICIENCIA 2)
  // ---------------------------------------------------------------------------

  /**
   * Valida estrictamente que un objetivo a auditar exista en el inventario real.
   * Si no existe o no tiene IP declarada, aborta inmediatamente (Fail-Fast).
   */
  async validateTargetAsset(targetId: string): Promise<NetworkAsset> {
    if (!targetId || !targetId.trim()) {
      throw new InvalidTopologyError('El identificador de objetivo targetId no puede ser vacío');
    }

    const asset = await this.prisma.networkAsset.findUnique({
      where: { id: targetId.trim() },
      include: { segment: true },
    });

    if (!asset) {
      throw new TopologyReferenceNotFoundError(
        `Objetivo no autorizado: El activo '${targetId}' no está declarado en la topología del laboratorio Air-Gapped`,
      );
    }

    if (asset.ip) {
      validateAirGappedContainment(asset.ip);
    }

    return asset;
  }

  // ---------------------------------------------------------------------------
  // 4. GESTIÓN DE ENLACES Y RELACIONES TOPOLÓGICAS (TOPOLOGY EDGES)
  // ---------------------------------------------------------------------------

  async createEdge(dto: CreateEdgeDto): Promise<TopologyEdgeResponse> {
    if (dto.source.kind === dto.target.kind && dto.source.id === dto.target.id) {
      throw new InvalidTopologyError('No se permiten auto-enlaces sobre el mismo recurso');
    }

    await this.requireEndpointExists(dto.source.kind, dto.source.id);
    await this.requireEndpointExists(dto.target.kind, dto.target.id);

    const edge = await this.prisma.topologyEdge.create({
      data: {
        relation: dto.relation.trim(),
        ...(dto.source.kind === 'SEGMENT' ? { sourceSegment: { connect: { id: dto.source.id } } } : {}),
        ...(dto.source.kind === 'ASSET' ? { sourceAsset: { connect: { id: dto.source.id } } } : {}),
        ...(dto.source.kind === 'ESP32' ? { sourceNode: { connect: { nodeId: dto.source.id } } } : {}),
        ...(dto.target.kind === 'SEGMENT' ? { targetSegment: { connect: { id: dto.target.id } } } : {}),
        ...(dto.target.kind === 'ASSET' ? { targetAsset: { connect: { id: dto.target.id } } } : {}),
        ...(dto.target.kind === 'ESP32' ? { targetNode: { connect: { nodeId: dto.target.id } } } : {}),
      },
    });

    return {
      id: edge.id,
      source: toGraphId(dto.source.kind, dto.source.id),
      target: toGraphId(dto.target.kind, dto.target.id),
      relation: edge.relation,
    };
  }

  private async requireEndpointExists(kind: TopologyKind, id: string): Promise<void> {
    if (kind === 'SEGMENT') {
      const segment = await this.prisma.networkSegment.findUnique({ where: { id } });
      if (!segment) throw new TopologyReferenceNotFoundError(`Segmento de red '${id}' no encontrado`);
    } else if (kind === 'ASSET') {
      const asset = await this.prisma.networkAsset.findUnique({ where: { id } });
      if (!asset) throw new TopologyReferenceNotFoundError(`Activo de red '${id}' no encontrado`);
    } else if (kind === 'ESP32') {
      const node = await this.prisma.esp32Node.findUnique({ where: { nodeId: id } });
      if (!node) throw new TopologyReferenceNotFoundError(`Sonda ESP32 '${id}' no encontrada en el inventario`);
    }
  }

  // ---------------------------------------------------------------------------
  // 5. COMPOSICIÓN DEL GRAFO UNIFICADO DE TOPOLOGÍA (VISUALIZADOR CYTOSCAPE)
  // ---------------------------------------------------------------------------

  async getTopologyGraph(): Promise<TopologyGraphResponse> {
    const [segments, assets, edges, esp32Nodes] = await Promise.all([
      this.prisma.networkSegment.findMany({ orderBy: { name: 'asc' } }),
      this.prisma.networkAsset.findMany({ orderBy: { name: 'asc' } }),
      this.prisma.topologyEdge.findMany(),
      this.nodesService.findAll(),
    ]);

    const segmentIds = new Set(segments.map((s) => s.id));

    const nodes: TopologyNodeResponse[] = [
      ...segments.map((seg) => ({
        id: toGraphId('SEGMENT', seg.id),
        resourceId: seg.id,
        kind: 'SEGMENT' as const,
        label: seg.name,
        type: seg.type,
        segmentId: toGraphId('SEGMENT', seg.id),
        status: null,
        cidr: seg.cidr,
      })),
      ...assets.map((ast) => ({
        id: toGraphId('ASSET', ast.id),
        resourceId: ast.id,
        kind: 'ASSET' as const,
        label: ast.name,
        type: ast.type,
        segmentId: toGraphId('SEGMENT', ast.segmentId),
        status: null,
        ip: ast.ip,
      })),
      ...esp32Nodes.map((node) => ({
        id: toGraphId('ESP32', node.nodeId),
        resourceId: node.nodeId,
        kind: 'ESP32' as const,
        label: node.nodeId,
        type: 'ESP32',
        logicalSegment: node.logicalSegment,
        segmentId: segmentIds.has(node.logicalSegment) ? toGraphId('SEGMENT', node.logicalSegment) : null,
        status: node.status,
        ip: node.ip,
      })),
    ];

    const mappedEdges: TopologyEdgeResponse[] = edges.map((edge) => {
      let sourceId = '';
      if (edge.sourceSegmentId) sourceId = toGraphId('SEGMENT', edge.sourceSegmentId);
      else if (edge.sourceAssetId) sourceId = toGraphId('ASSET', edge.sourceAssetId);
      else if (edge.sourceNodeId) sourceId = toGraphId('ESP32', edge.sourceNodeId);

      let targetId = '';
      if (edge.targetSegmentId) targetId = toGraphId('SEGMENT', edge.targetSegmentId);
      else if (edge.targetAssetId) targetId = toGraphId('ASSET', edge.targetAssetId);
      else if (edge.targetNodeId) targetId = toGraphId('ESP32', edge.targetNodeId);

      return {
        id: edge.id,
        source: sourceId,
        target: targetId,
        relation: edge.relation,
      };
    });

    return {
      nodes,
      edges: mappedEdges,
    };
  }
}
