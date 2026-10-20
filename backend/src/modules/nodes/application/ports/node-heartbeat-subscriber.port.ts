export const NODE_HEARTBEAT_SUBSCRIBER = Symbol('NODE_HEARTBEAT_SUBSCRIBER');

export interface NodeHeartbeatSubscriberPort {
  /** Ensure the backend listens for heartbeats from this nodeId. */
  subscribeNode(nodeId: string): Promise<void>;
}
