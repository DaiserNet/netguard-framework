import { ExpectedResult, VALID_EXPECTED_RESULTS } from './enums/expected-result';
import { TestVector, VALID_TEST_VECTORS } from './enums/test-vector';
import {
  InvalidExpectedResultError,
  InvalidPortError,
  InvalidTestCaseError,
  InvalidVectorError,
} from './errors/test-case.errors';

export const MAX_IDENTIFIER_LENGTH = 100;
export const MAX_NODE_ID_LENGTH = 50;
export const MAX_PROTOCOL_LENGTH = 50;
export const MIN_PORT = 1;
export const MAX_PORT = 65535;

const TEXT_LABEL_PATTERN = /^(?=.*\S)[^\p{Cc}]+$/u;

function formatUnknown(value: unknown): string {
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  if (value === null) return 'null';
  if (value === undefined) return 'undefined';
  try {
    return JSON.stringify(value);
  } catch {
    return '[unformattable value]';
  }
}

export interface ValidatedTestCaseInput {
  readonly auditId: string;
  readonly sourceNodeId: string;
  readonly targetId: string;
  readonly protocol: string;
  readonly port: number | null;
  readonly vector: TestVector;
  readonly expectedResult: ExpectedResult;
}

export function validateExpectedResult(value: unknown): ExpectedResult {
  if (typeof value !== 'string' || !VALID_EXPECTED_RESULTS.includes(value as ExpectedResult)) {
    throw new InvalidExpectedResultError(
      `Invalid expected_result: '${formatUnknown(value)}'. Allowed values: ${VALID_EXPECTED_RESULTS.join(', ')}`,
    );
  }
  return value as ExpectedResult;
}

export function validateTestVector(value: unknown): TestVector {
  if (typeof value !== 'string' || !VALID_TEST_VECTORS.includes(value as TestVector)) {
    throw new InvalidVectorError(
      `Invalid vector: '${formatUnknown(value)}'. Allowed values: ${VALID_TEST_VECTORS.join(', ')}`,
    );
  }
  return value as TestVector;
}

export function validatePort(port: unknown, vector: TestVector): number | null {
  if (port === undefined || port === null) {
    if (vector === TestVector.CONNECTIVITY) {
      throw new InvalidPortError('Port is required for CONNECTIVITY vector');
    }
    return null;
  }

  if (typeof port !== 'number' || !Number.isInteger(port) || port < MIN_PORT || port > MAX_PORT) {
    throw new InvalidPortError(
      `Port must be an integer between ${MIN_PORT} and ${MAX_PORT}, got: ${formatUnknown(port)}`,
    );
  }

  return port;
}

export function validateLabel(value: unknown, fieldName: string, maxLength: number): string {
  if (typeof value !== 'string' || value.length === 0 || value.length > maxLength || !TEXT_LABEL_PATTERN.test(value)) {
    throw new InvalidTestCaseError(
      `${fieldName} must contain 1-${maxLength} characters with non-whitespace content and no control characters`,
    );
  }
  return value.trim();
}

export function validateTestCaseInput(input: unknown): ValidatedTestCaseInput {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    throw new InvalidTestCaseError('Test case payload must be an object');
  }

  const raw = input as Record<string, unknown>;

  const auditId = validateLabel(raw.auditId ?? raw.audit_id, 'auditId', MAX_IDENTIFIER_LENGTH);
  const sourceNodeId = validateLabel(raw.sourceNodeId ?? raw.source_node_id, 'sourceNodeId', MAX_NODE_ID_LENGTH);
  const targetId = validateLabel(raw.targetId ?? raw.target_id, 'targetId', MAX_IDENTIFIER_LENGTH);
  const protocol = validateLabel(raw.protocol, 'protocol', MAX_PROTOCOL_LENGTH);
  const vector = validateTestVector(raw.vector);
  const expectedResult = validateExpectedResult(raw.expectedResult ?? raw.expected_result);
  const port = validatePort(raw.port, vector);

  return {
    auditId,
    sourceNodeId,
    targetId,
    protocol,
    port,
    vector,
    expectedResult,
  };
}
