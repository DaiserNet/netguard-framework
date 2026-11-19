export type NodeStatus = 'ACTIVE' | 'INACTIVE' | 'EXECUTING' | 'ERROR';

export interface NodeDetailsDto {
  node_id: string;
  firmware_version: string;
  ip: string;
  logical_segment: string;
  status: NodeStatus;
  last_activity_at: string;
  error_reason: string | null;
  registered_at: string;
  created_at?: string;
  updated_at?: string;
}

export interface Esp32Node {
  readonly deviceType?: string;
  readonly agentVersion?: string;
  readonly capabilities?: string[];
  readonly nodeId: string;
  readonly firmwareVersion: string;
  readonly ip: string;
  readonly logicalSegment: string;
  readonly status: NodeStatus;
  readonly lastActivityAt: string;
  readonly errorReason: string | null;
  readonly registeredAt: string;
  readonly createdAt?: string;
  readonly updatedAt?: string;
}

export interface NodeStatusChangedPayload {
  readonly previousStatus: NodeStatus;
  readonly status: NodeStatus;
}

export interface NodeStatusChangedEvent {
  readonly eventType: 'node.status.changed';
  readonly version: number;
  readonly occurredAt: string;
  readonly nodeId: string;
  readonly auditId: string | null;
  readonly executionId: string | null;
  readonly testCaseId: string | null;
  readonly payload: NodeStatusChangedPayload;
}
