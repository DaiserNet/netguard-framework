export type MessageTransportErrorCode =
  | 'NOT_CONNECTED' | 'INVALID_TOPIC' | 'ALREADY_SUBSCRIBED'
  | 'PUBLISH_FAILED' | 'SUBSCRIBE_FAILED' | 'UNSUBSCRIBE_FAILED'
  | 'CONNECTION_LOST' | 'TIMEOUT' | 'SHUTTING_DOWN';

/** Stable, sanitized errors: no library error, credentials, topics or payloads. */
export class MessageTransportError extends Error {
  constructor(readonly code: MessageTransportErrorCode) {
    super('Message transport: ' + code);
    this.name = 'MessageTransportError';
  }
}
