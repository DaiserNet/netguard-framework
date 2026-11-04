export type MessageTransportErrorCode =
  | 'NOT_CONNECTED'
  | 'INVALID_TOPIC'
  | 'ALREADY_SUBSCRIBED'
  | 'SUBSCRIBE_FAILED'
  | 'UNSUBSCRIBE_FAILED'
  | 'PUBLISH_FAILED'
  | 'TIMEOUT'
  | 'CONNECTION_LOST'
  | 'SHUTTING_DOWN';

export class MessageTransportError extends Error {
  constructor(readonly code: MessageTransportErrorCode) {
    super(`Error en capa de transporte MQTT: ${code}`);
    this.name = 'MessageTransportError';
  }
}
