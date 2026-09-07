import type { LogicalTopology } from '../../../domain/logical-topology';
export interface TopologyNodeResponse {
  id: string; resourceId: string; kind: string; label: string; type: string | null;
  segmentId: string | null; status: string | null; logicalSegment?: string; ip?: string | null; cidr?: string | null;
}
export interface TopologyResponse {
  nodes: TopologyNodeResponse[];
  edges: { id: string; source: string; target: string; relation: string }[];
}
export function toTopologyResponse(topology: LogicalTopology): TopologyResponse {
  return { nodes: topology.nodes.map(node => ({ ...node })), edges: topology.edges.map(edge => ({ ...edge })) };
}
