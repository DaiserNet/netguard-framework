import type { TopologyKind } from './create-edge.dto';

export interface TopologyNodeResponse {
  id: string;
  resourceId: string;
  kind: TopologyKind;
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

export interface TopologyGraphResponse {
  nodes: TopologyNodeResponse[];
  edges: TopologyEdgeResponse[];
}
