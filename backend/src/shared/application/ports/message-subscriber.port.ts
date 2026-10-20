export const MESSAGE_SUBSCRIBER = Symbol('MESSAGE_SUBSCRIBER');

export type MessageHandler = (topic: string, payload: Uint8Array) => void | Promise<void>;

export interface MessageSubscriberPort {
  /** One handler per exact topic. No wildcard filters. Reinstated on reconnect.
   * Handlers may receive duplicates; no persistence or business acknowledgement. */
  subscribe(topic: string, handler: MessageHandler): Promise<void>;
  unsubscribe(topic: string): Promise<void>;
}
