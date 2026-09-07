import type { NodeStatus } from '../../nodes/domain/node-status';

export const TopologyKind = { SEGMENT: 'SEGMENT', ASSET: 'ASSET', ESP32: 'ESP32' } as const;
export type TopologyKind = typeof TopologyKind[keyof typeof TopologyKind];
export interface NetworkSegment { readonly id: string; readonly name: string; readonly cidr: string | null; readonly type: string | null }
export interface NetworkAsset { readonly id: string; readonly name: string; readonly type: string; readonly ip: string | null; readonly segmentId: string }
export interface TopologyEndpoint { readonly id: string; readonly kind: TopologyKind }
export interface TopologyEdge { readonly id: string; readonly source: TopologyEndpoint; readonly target: TopologyEndpoint; readonly relation: string }
export interface LogicalTopologyNode {
  readonly id: string;
  readonly resourceId: string;
  readonly kind: TopologyKind;
  readonly label: string;
  readonly type: string | null;
  readonly segmentId: string | null;
  readonly logicalSegment?: string;
  readonly status: NodeStatus | null;
  readonly ip?: string | null;
  readonly cidr?: string | null;
}
export interface LogicalTopology {
  readonly nodes: LogicalTopologyNode[];
  readonly edges: { id: string; source: string; target: string; relation: string }[];
}
export function topologyId(kind: TopologyKind, id: string): string { return kind + ':' + id; }
