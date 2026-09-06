import type { JsonObject, JsonValue } from '../../../../shared/domain/json';
import { NODE_ID_MAX_LENGTH, NODE_ID_PATTERN } from '../../../nodes/domain/node-registration';
import { ExpectedResult, VALID_EXPECTED_RESULTS } from '../../domain/enums/expected-result';
import { TestVector, VALID_TEST_VECTORS } from '../../domain/enums/test-vector';
import { InvalidTelemetryError } from '../../domain/telemetry-event';

export interface TelemetryContract {
  eventId?: string;
  durationMs?: number;
  executionId: string;
  testCaseId: string;
  auditId: string;
  nodeId: string;
  sourceNodeId: string;
  targetId: string;
  vector: TestVector;
  timestamp: string;
  observedResult: ExpectedResult;
  details: JsonObject;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const UTC_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/;
const LABEL = /^(?=.*\S)[^\p{Cc}]+$/u;

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    && Object.getPrototypeOf(value) === Object.prototype;
}

function json(value: unknown, depth = 0): value is JsonValue {
  if (depth > 32) return false;
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return true;
  if (typeof value === 'number') return Number.isFinite(value);
  if (Array.isArray(value)) return value.every((item: unknown) => json(item, depth + 1));
  return object(value) && Object.values(value).every(item => json(item, depth + 1));
}

export type TelemetryCorrelation = Pick<TelemetryContract,
  'executionId' | 'testCaseId' | 'nodeId' | 'sourceNodeId' | 'auditId' | 'targetId' | 'vector'>;

export function validateTelemetryCorrelation(input: unknown): TelemetryCorrelation {
  if (!object(input)) throw new InvalidTelemetryError('INVALID_OBJECT');
  for (const key of ['executionId', 'testCaseId']) {
    if (typeof input[key] !== 'string' || !UUID.test(input[key])) throw new InvalidTelemetryError('INVALID_' + key);
  }
  for (const key of ['nodeId', 'sourceNodeId']) {
    const value = input[key];
    if (typeof value !== 'string' || value.length > NODE_ID_MAX_LENGTH || !NODE_ID_PATTERN.test(value)) {
      throw new InvalidTelemetryError('INVALID_' + key);
    }
  }
  for (const key of ['auditId', 'targetId']) {
    const value = input[key];
    if (typeof value !== 'string' || value.length > 100 || !LABEL.test(value)) throw new InvalidTelemetryError('INVALID_' + key);
  }
  if (!VALID_TEST_VECTORS.includes(input.vector as TestVector)) throw new InvalidTelemetryError('INVALID_VECTOR');
  return {
    executionId: input.executionId as string, testCaseId: input.testCaseId as string,
    nodeId: input.nodeId as string, sourceNodeId: input.sourceNodeId as string,
    auditId: input.auditId as string, targetId: input.targetId as string, vector: input.vector as TestVector,
  };
}

export function validateTelemetry(input: unknown): TelemetryContract {
  validateTelemetryCorrelation(input);
  if (!object(input)) throw new InvalidTelemetryError('INVALID_OBJECT');
  if (!VALID_EXPECTED_RESULTS.includes(input.observedResult as ExpectedResult)) throw new InvalidTelemetryError('INVALID_OBSERVED_RESULT');
  const timestamp = input.timestamp;
  if (typeof timestamp !== 'string' || !UTC_TIMESTAMP.test(timestamp)) throw new InvalidTelemetryError('INVALID_TIMESTAMP');
  const date = new Date(timestamp);
  const canonical = timestamp.includes('.') ? timestamp : timestamp.replace('Z', '.000Z');
  if (!Number.isFinite(date.getTime()) || date.toISOString() !== canonical) throw new InvalidTelemetryError('INVALID_TIMESTAMP');
  if (!object(input.details) || !json(input.details)) throw new InvalidTelemetryError('INVALID_DETAILS');
  if (input.eventId !== undefined && (typeof input.eventId !== 'string'
    || input.eventId.length > 100 || !LABEL.test(input.eventId))) throw new InvalidTelemetryError('INVALID_EVENT_ID');
  if (input.durationMs !== undefined && (typeof input.durationMs !== 'number'
    || !Number.isSafeInteger(input.durationMs) || input.durationMs < 0 || input.durationMs > 2147483647)) {
    throw new InvalidTelemetryError('INVALID_DURATION');
  }
  // Explicit mapping excludes unrecognized fields from persisted observations.
  return {
    ...(input.eventId === undefined ? {} : { eventId: input.eventId }),
    ...(input.durationMs === undefined ? {} : { durationMs: input.durationMs }),
    executionId: input.executionId as string, testCaseId: input.testCaseId as string,
    auditId: input.auditId as string, nodeId: input.nodeId as string,
    sourceNodeId: input.sourceNodeId as string, targetId: input.targetId as string,
    vector: input.vector as TestVector, timestamp,
    observedResult: input.observedResult as ExpectedResult, details: input.details,
  };
}
