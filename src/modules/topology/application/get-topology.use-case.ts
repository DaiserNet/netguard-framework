import type { NodeActivityRepository } from '../../nodes/application/ports/node-activity.repository';
import { topologyId, type LogicalTopology } from '../domain/logical-topology';
import { TopologyRepositoryError } from '../domain/topology.errors';
import type { SegmentRepository } from './ports/segment.repository';
import type { AssetRepository } from './ports/asset.repository';
import type { EdgeRepository } from './ports/edge.repository';

export class GetTopologyUseCase {
  constructor(private readonly segments: SegmentRepository, private readonly assets: AssetRepository,
    private readonly edges: EdgeRepository, private readonly nodes: Pick<NodeActivityRepository, 'findAll'>) {}

  async execute(): Promise<LogicalTopology> {
    try {
      const [segments, assets, edges, nodes] = await Promise.all([
        this.segments.findAll(), this.assets.findAll(), this.edges.findAll(), this.nodes.findAll(),
      ]);
      const segmentIds = new Set(segments.map(segment => segment.id));
      return {
        nodes: [
          ...segments.map(segment => ({ id: topologyId('SEGMENT', segment.id), resourceId: segment.id,
            kind: 'SEGMENT' as const, label: segment.name, type: segment.type,
            segmentId: topologyId('SEGMENT', segment.id), status: null, cidr: segment.cidr })),
          ...assets.map(asset => ({ id: topologyId('ASSET', asset.id), resourceId: asset.id,
            kind: 'ASSET' as const, label: asset.name, type: asset.type,
            segmentId: topologyId('SEGMENT', asset.segmentId), status: null, ip: asset.ip })),
          ...nodes.map(node => ({ id: topologyId('ESP32', node.nodeId), resourceId: node.nodeId,
            kind: 'ESP32' as const, label: node.nodeId, type: 'ESP32', logicalSegment: node.logicalSegment,
            segmentId: segmentIds.has(node.logicalSegment) ? topologyId('SEGMENT', node.logicalSegment) : null,
            // Registration already supplies ACTIVE. Legacy records without status remain unknown,
            // as in the HU-003 registration response; do not fabricate operational availability.
            status: node.status ?? null, ip: node.ip })),
        ],
        edges: edges.map(edge => ({ id: edge.id, source: topologyId(edge.source.kind, edge.source.id),
          target: topologyId(edge.target.kind, edge.target.id), relation: edge.relation })),
      };
    } catch { throw new TopologyRepositoryError(); }
  }
}
