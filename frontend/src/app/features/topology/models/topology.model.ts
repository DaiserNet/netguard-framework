import { NodeStatus } from '../../nodes/models/node.model';

export type TopologyKind = 'SEGMENT' | 'ASSET' | 'ESP32' | 'ORANGE_PI';

export function isOrangePiTopologyNode(
  node: Pick<TopologyNode, 'kind' | 'type'> | null | undefined
): boolean {
  if (!node) return false;
  return node.kind === 'ORANGE_PI' || node.type === 'ORANGE_PI';
}

export function isProbeTopologyNode(
  node: Pick<TopologyNode, 'kind' | 'type'> | null | undefined
): boolean {
  if (!node) return false;
  return node.kind === 'ESP32' || node.kind === 'ORANGE_PI' || node.type === 'ORANGE_PI';
}

export interface TopologyNodeResponse {
  id: string;
  resourceId: string;
  kind: string;
  label: string;
  type: string | null;
  segmentId: string | null;
  status: string | null;
  logicalSegment?: string;
  ip?: string | null;
  cidr?: string | null;
}

export interface TopologyEdgeResponse {
  id: string;
  source: string;
  target: string;
  relation: string;
}

export interface TopologyResponse {
  nodes: TopologyNodeResponse[];
  edges: TopologyEdgeResponse[];
}

export interface TopologyNode {
  readonly id: string;
  readonly resourceId: string;
  readonly kind: TopologyKind;
  readonly label: string;
  readonly type: string | null;
  readonly segmentId: string | null;
  readonly status: NodeStatus | null;
  readonly logicalSegment?: string;
  readonly ip?: string | null;
  readonly cidr?: string | null;
}

export interface TopologyEdge {
  readonly id: string;
  readonly source: string;
  readonly target: string;
  readonly relation: string;
}

export interface LogicalTopology {
  readonly nodes: TopologyNode[];
  readonly edges: TopologyEdge[];
}

export interface AuditPath {
  readonly originNodeId: string | null;
  readonly originSegmentId: string | null;
  readonly targetAssetId: string | null;
  readonly targetSegmentId: string | null;
}
