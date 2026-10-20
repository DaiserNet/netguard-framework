export const MESSAGE_PUBLISHER = Symbol('MESSAGE_PUBLISHER');

export interface MessagePublisherPort {
  /** Broker acknowledgement only; does not imply execution by a node.
   * Delivery may be duplicated or uncertain after a connection failure. */
  publish(topic: string, payload: string | Uint8Array): Promise<void>;
}
