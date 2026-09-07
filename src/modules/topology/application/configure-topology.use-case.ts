import { randomUUID } from 'node:crypto';
import type { NodeActivityRepository } from '../../nodes/application/ports/node-activity.repository';
import type { NetworkSegment, NetworkAsset, TopologyEdge, TopologyEndpoint } from '../domain/logical-topology';
import { DuplicateTopologyError, InvalidTopologyError, TopologyReferenceNotFoundError, TopologyRepositoryError } from '../domain/topology.errors';
import { optionalCidr, optionalIp, requiredText, validateEndpoint } from '../domain/topology-validation';
import type { SegmentRepository } from './ports/segment.repository';
import type { AssetRepository } from './ports/asset.repository';
import type { EdgeRepository } from './ports/edge.repository';

export class ConfigureTopologyUseCase {
  constructor(private readonly segments: SegmentRepository, private readonly assets: AssetRepository,
    private readonly edges: EdgeRepository, private readonly nodes: Pick<NodeActivityRepository, 'findById'>) {}

  createSegment(input: NetworkSegment): Promise<NetworkSegment> {
    return this.controlled(async () => {
      const segment = { id: requiredText(input.id, 'id'), name: requiredText(input.name, 'name'),
        cidr: optionalCidr(input.cidr), type: input.type === null ? null : requiredText(input.type, 'type', 50) };
      return this.segments.create(segment);
    });
  }

  createAsset(input: NetworkAsset): Promise<NetworkAsset> {
    return this.controlled(async () => {
      const asset = { id: requiredText(input.id, 'id'), name: requiredText(input.name, 'name'),
        type: requiredText(input.type, 'type', 50), ip: optionalIp(input.ip), segmentId: requiredText(input.segmentId, 'segmentId') };
      await this.requireEndpoint({ kind: 'SEGMENT', id: asset.segmentId });
      return this.assets.create(asset);
    });
  }

  createEdge(input: Omit<TopologyEdge, 'id'>): Promise<TopologyEdge> {
    return this.controlled(async () => {
      validateEndpoint(input.source);
      validateEndpoint(input.target);
      const relation = requiredText(input.relation, 'relation', 50);
      if (input.source.kind === input.target.kind && input.source.id === input.target.id) throw new InvalidTopologyError('Self edges are not allowed');
      await this.requireEndpoint(input.source);
      await this.requireEndpoint(input.target);
      return this.edges.create({ id: randomUUID(), source: input.source, target: input.target, relation });
    });
  }

  private async requireEndpoint(endpoint: TopologyEndpoint): Promise<void> {
    const repository = endpoint.kind === 'SEGMENT' ? this.segments : endpoint.kind === 'ASSET' ? this.assets : this.nodes;
    if (!await repository.findById(endpoint.id)) throw new TopologyReferenceNotFoundError(endpoint.kind + ' ' + endpoint.id + ' does not exist');
  }

  private async controlled<T>(operation: () => Promise<T>): Promise<T> {
    try { return await operation(); } catch (error) {
      if (error instanceof InvalidTopologyError || error instanceof TopologyReferenceNotFoundError || error instanceof DuplicateTopologyError) throw error;
      throw new TopologyRepositoryError();
    }
  }
}
