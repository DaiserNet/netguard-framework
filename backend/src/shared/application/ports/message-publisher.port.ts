export const MESSAGE_PUBLISHER = Symbol('MESSAGE_PUBLISHER');

export interface MessagePublisherPort {
  /**
   * Publica un mensaje en un tópico MQTT con QoS 1 (al menos una vez).
   */
  publish(topic: string, payload: string | Uint8Array): Promise<void>;
}
