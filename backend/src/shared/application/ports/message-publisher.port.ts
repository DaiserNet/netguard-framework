export const MESSAGE_PUBLISHER = Symbol('MESSAGE_PUBLISHER');

export interface MessagePublisherPort {
  /**
   * Publica un mensaje en un tópico MQTT con QoS 1 (al menos una vez) y retain: false.
   */
  publish(topic: string, payload: string | Uint8Array): Promise<void>;

  /**
   * Publica un comando operativo hacia `netguard/nodes/{nodeId}/command` con QoS 1 sin retener (BE-04).
   */
  publishCommand?(nodeId: string, payload: string | Record<string, unknown> | Uint8Array): Promise<void>;
}
