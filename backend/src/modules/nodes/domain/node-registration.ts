import { isIP } from 'node:net';
import type { NodeRegistration } from './entities/esp32-node';

export const NODE_ID_MAX_LENGTH = 50;
export const FIRMWARE_VERSION_MAX_LENGTH = 50;
export const LOGICAL_SEGMENT_MAX_LENGTH = 100;
export const NODE_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]*(?![\s\S])/;
export const REGISTRATION_LABEL_PATTERN = /^(?=.*\S)[^\p{Cc}]+(?![\s\S])/u;
export const UNSCOPED_IP_PATTERN = /^[^%]+$/;

export class InvalidNodeRegistrationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidNodeRegistrationError';
  }
}

function isLabel(value: unknown, maxLength: number): value is string {
  return typeof value === 'string' && value.length <= maxLength && REGISTRATION_LABEL_PATTERN.test(value);
}

/** Also protects future non-HTTP adapters; no implicit coercion or identity normalization. */
export function validateNodeRegistration(input: unknown): asserts input is NodeRegistration {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    throw new InvalidNodeRegistrationError('Node registration must be an object');
  }

  const data = input as Record<string, unknown>;
  if (typeof data.nodeId !== 'string' || data.nodeId.length > NODE_ID_MAX_LENGTH || !NODE_ID_PATTERN.test(data.nodeId)) {
    throw new InvalidNodeRegistrationError('node_id must contain 1-50 letters, digits, dots, underscores, colons or hyphens and start with a letter or digit');
  }
  if (!isLabel(data.firmwareVersion, FIRMWARE_VERSION_MAX_LENGTH)) {
    throw new InvalidNodeRegistrationError('firmware_version must contain 1-50 characters, with non-whitespace content and no control characters');
  }
  if (typeof data.ip !== 'string' || data.ip.length > 45 || !UNSCOPED_IP_PATTERN.test(data.ip) || isIP(data.ip) === 0) {
    throw new InvalidNodeRegistrationError('ip must be an IPv4 or IPv6 address without a subnet prefix or zone identifier');
  }
  if (!isLabel(data.logicalSegment, LOGICAL_SEGMENT_MAX_LENGTH)) {
    throw new InvalidNodeRegistrationError('logical_segment must contain 1-100 characters, with non-whitespace content and no control characters');
  }
}
