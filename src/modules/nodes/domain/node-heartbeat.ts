import { NODE_ID_MAX_LENGTH, NODE_ID_PATTERN } from './node-registration';
import { InvalidHeartbeatPayloadError } from './node-status';

export interface NodeHeartbeatInput {
  readonly nodeId: string;
  readonly timestamp?: string;
}

export function validateNodeHeartbeat(input: unknown): asserts input is NodeHeartbeatInput {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    throw new InvalidHeartbeatPayloadError('Heartbeat payload must be a JSON object');
  }

  const data = input as Record<string, unknown>;
  if (
    typeof data.nodeId !== 'string' ||
    data.nodeId.length === 0 ||
    data.nodeId.length > NODE_ID_MAX_LENGTH ||
    !NODE_ID_PATTERN.test(data.nodeId)
  ) {
    throw new InvalidHeartbeatPayloadError(
      'nodeId must contain 1-50 letters, digits, dots, underscores, colons or hyphens and start with a letter or digit',
    );
  }

  if (data.timestamp !== undefined) {
    if (typeof data.timestamp !== 'string' || Number.isNaN(Date.parse(data.timestamp))) {
      throw new InvalidHeartbeatPayloadError('timestamp must be a valid ISO 8601 date string when provided');
    }
  }
}
