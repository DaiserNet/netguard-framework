export const MESSAGE_SUBSCRIBER = Symbol('MESSAGE_SUBSCRIBER');

export type MessageHandler = (topic: string, payload: Uint8Array) => void | Promise<void>;

export interface MessageSubscriberPort {
  /**
   * Registra un manejador para un tópico específico.
   */
  subscribe(topic: string, handler: MessageHandler): Promise<void>;

  /**
   * Cancela la suscripción a un tópico específico.
   */
  unsubscribe(topic: string): Promise<void>;
}
