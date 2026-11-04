import { ExpectedResult } from '../../test-cases/models/test-case.model';
import { ExecutionStatus } from '../../dashboard/models/execution.model';

export type EvaluationResult = 'PASS' | 'FAIL' | 'ERROR';

export type RealtimeTimeRange = 'all' | '15m' | '1h' | '24h';

export interface EvidenceStoredPayload {
  readonly telemetryId: string;
  readonly sourceNodeId: string;
  readonly targetId: string;
  readonly expectedResult: ExpectedResult | null;
  readonly observedResult: ExpectedResult | null;
  readonly durationMs?: number | null;
  readonly status: ExecutionStatus;
}

export interface EvidenceStoredEvent {
  readonly eventType: 'evidence.stored';
  readonly version: number;
  readonly occurredAt: string;
  readonly auditId: string | null;
  readonly executionId: string | null;
  readonly testCaseId: string | null;
  readonly nodeId: string;
  readonly payload: EvidenceStoredPayload;
}

export interface AuditEvaluatedPayload {
  readonly sourceNodeId: string;
  readonly targetId: string;
  readonly expectedResult: ExpectedResult | null;
  readonly observedResult: ExpectedResult | null;
  readonly status: ExecutionStatus;
  readonly evaluation: EvaluationResult;
}

export interface AuditEvaluatedEvent {
  readonly eventType: 'audit.evaluated';
  readonly version: number;
  readonly occurredAt: string;
  readonly auditId: string | null;
  readonly executionId: string | null;
  readonly testCaseId: string | null;
  readonly nodeId: string;
  readonly payload: AuditEvaluatedPayload;
}

export interface RealtimeAuditRecord {
  readonly executionId: string;
  readonly auditId: string;
  readonly testCaseId: string;
  readonly nodeId: string;
  readonly sourceNodeId: string;
  readonly targetId: string;
  readonly expectedResult: ExpectedResult | null;
  readonly observedResult: ExpectedResult | null;
  readonly executionStatus: ExecutionStatus;
  readonly evaluation: EvaluationResult | null;
  readonly timestamp: string;
}
