import type { TestCaseProps } from '../../test-cases/domain/entities/test-case';
import type { TestExecution } from '../../test-cases/domain/test-execution';
import type { TelemetryEvent } from '../../test-cases/domain/telemetry-event';

export interface AuditEvidenceSnapshot {
  readonly auditId: string;
  readonly executionId: string;
  readonly testCaseId: string;
  readonly nodeId: string;
  readonly sourceNodeId: string;
  readonly targetId: string;
  readonly protocol: string;
  readonly port: number | null;
  readonly vector: TestCaseProps['vector'];
  readonly expectedResult: TestCaseProps['expectedResult'];
  readonly executionCreatedAt: Date;
  readonly sentAt: Date | null;
  /** Measured by the producer; null when HU-012 did not provide a duration. */
  readonly durationMs: number | null;
}
export interface AuditEvidence extends AuditEvidenceSnapshot {
  readonly telemetryId: string;
  readonly observedResult: TelemetryEvent['observedResult'];
  readonly timestamp: Date;
  readonly receivedAt: Date;
  readonly details: TelemetryEvent['details'];
  readonly eventId: string | null;
}
export interface AuditRecord {
  readonly auditId: string;
  readonly testCases: (TestCaseProps & {
    executions: (TestExecution & {
      evaluation?: import('./audit-evaluation').Evaluation | null;
      evaluatedAt?: Date | null;
      evaluationTelemetryId?: string | null;
      evidence: AuditEvidence[];
    })[];
  })[];
}
export class AuditEvidenceConsistencyError extends Error {
  constructor() { super('Audit evidence relations are inconsistent'); }
}
export class AuditEvidenceConflictError extends Error {
  constructor() { super('Telemetry event identity was reused with different content'); }
}

