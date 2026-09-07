import { Injectable } from '@nestjs/common';
import type { TopologyEdge as PrismaEdge } from '../../../../generated/prisma/client';
import { PrismaService } from '../../../../shared/infrastructure/persistence/prisma.service';
import type { EdgeRepository } from '../../application/ports/edge.repository';
import type { TopologyEdge, TopologyEndpoint } from '../../domain/logical-topology';
import { TopologyRepositoryError } from '../../domain/topology.errors';
import { topologyWrite } from './topology-persistence-error';
function endpoint(segment: string | null, asset: string | null, node: string | null): TopologyEndpoint {
  if (segment !== null) return { kind: 'SEGMENT', id: segment };
  if (asset !== null) return { kind: 'ASSET', id: asset };
  if (node !== null) return { kind: 'ESP32', id: node };
  throw new TopologyRepositoryError();
}
function toDomain(row: PrismaEdge): TopologyEdge {
  return { id: row.id, relation: row.relation,
    source: endpoint(row.sourceSegmentId, row.sourceAssetId, row.sourceNodeId),
    target: endpoint(row.targetSegmentId, row.targetAssetId, row.targetNodeId) };
}
@Injectable()
export class PrismaEdgeRepository implements EdgeRepository {
  constructor(private readonly prisma: PrismaService) {}
  async findAll(): Promise<TopologyEdge[]> { return (await this.prisma.topologyEdge.findMany({ orderBy: { id: 'asc' } })).map(toDomain); }
  async findById(id: string): Promise<TopologyEdge | null> {
    const row = await this.prisma.topologyEdge.findUnique({ where: { id } });
    return row ? toDomain(row) : null;
  }
  create(value: TopologyEdge): Promise<TopologyEdge> {
    return topologyWrite(async () => toDomain(await this.prisma.topologyEdge.create({ data: {
      id: value.id, relation: value.relation,
      sourceSegmentId: value.source.kind === 'SEGMENT' ? value.source.id : null,
      sourceAssetId: value.source.kind === 'ASSET' ? value.source.id : null,
      sourceNodeId: value.source.kind === 'ESP32' ? value.source.id : null,
      targetSegmentId: value.target.kind === 'SEGMENT' ? value.target.id : null,
      targetAssetId: value.target.kind === 'ASSET' ? value.target.id : null,
      targetNodeId: value.target.kind === 'ESP32' ? value.target.id : null,
    } })));
  }
}
