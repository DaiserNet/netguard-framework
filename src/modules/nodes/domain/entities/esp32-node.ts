import type { NodeStatus } from '../node-status';

export interface NodeRegistration {
  readonly nodeId: string;
  readonly firmwareVersion: string;
  readonly ip: string;
  readonly logicalSegment: string;
}

export interface Esp32Node extends NodeRegistration {
  /** Operational availability status in NetGuard-ESP (HU-005). */
  readonly status?: NodeStatus;
  /** Server-authoritative timestamp of last valid activity (heartbeat or registration). */
  readonly lastActivityAt?: Date;
  /** Failure condition description when status is ERROR, null otherwise. */
  readonly errorReason?: string | null;
  /** Most recent registration received by the server, not proof of current availability. */
  readonly registeredAt: Date;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

