export const NodeStatus = {
  ACTIVE: 'ACTIVE',
  INACTIVE: 'INACTIVE',
  EXECUTING: 'EXECUTING',
  ERROR: 'ERROR',
} as const;

export type NodeStatus = (typeof NodeStatus)[keyof typeof NodeStatus];

export class InvalidNodeStatusTransitionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidNodeStatusTransitionError';
  }
}

export class NodeNotFoundError extends Error {
  constructor(nodeId: string) {
    super(`Node '${nodeId}' not found`);
    this.name = 'NodeNotFoundError';
  }
}

export class InvalidNodeErrorReasonError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidNodeErrorReasonError';
  }
}

export class InvalidHeartbeatPayloadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidHeartbeatPayloadError';
  }
}

export const ERROR_REASON_MAX_LENGTH = 255;

/** Validates failure reason when transitioning to ERROR state. */
export function validateErrorReason(reason: unknown): string {
  if (typeof reason !== 'string') {
    throw new InvalidNodeErrorReasonError('error reason must be a non-empty string');
  }
  const trimmed = reason.trim();
  if (trimmed.length === 0 || trimmed.length > ERROR_REASON_MAX_LENGTH) {
    throw new InvalidNodeErrorReasonError(
      `error reason must contain between 1 and ${ERROR_REASON_MAX_LENGTH} non-whitespace characters`,
    );
  }
  return trimmed;
}
