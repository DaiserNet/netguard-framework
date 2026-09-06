import type { JsonObject } from '../../../shared/domain/json';
import type { TestVector } from './enums/test-vector';
import type { ExpectedResult } from './enums/expected-result';

export interface TelemetryEvent {
  readonly eventId?: string;
  readonly durationMs?: number;
  readonly executionId: string;
  readonly auditId: string;
  readonly sourceNodeId: string;
  readonly targetId: string;
  readonly vector: TestVector;
  /** Reuses the domain outcome vocabulary without comparing expected vs observed. */
  readonly observedResult: ExpectedResult;
  readonly timestamp: Date;
  readonly receivedAt: Date;
  readonly details: JsonObject;
}

export class InvalidTelemetryError extends Error {
  constructor(readonly code: string) {
    super('Telemetry rejected: ' + code);
    this.name = 'InvalidTelemetryError';
  }
}
