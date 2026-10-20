import type { NodeStatus } from '../../domain/node-status';

export interface NodeStatusChangedEvent {
  readonly nodeId: string;
  readonly previousStatus: NodeStatus;
  readonly status: NodeStatus;
  readonly lastActivityAt: Date;
}

export const NODE_STATUS_EVENT_PUBLISHER = Symbol('NODE_STATUS_EVENT_PUBLISHER');

export interface NodeStatusEventPublisherPort {
  /** Publish a domain event when a node transitions between operational states. */
  publishStatusChanged(event: NodeStatusChangedEvent): Promise<void> | void;
}
