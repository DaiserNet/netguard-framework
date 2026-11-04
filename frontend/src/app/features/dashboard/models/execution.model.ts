import { EvaluationResult } from '../../realtime/models/realtime-event.model';
import { ExpectedResult, TestCase } from '../../test-cases/models/test-case.model';

export type ExecutionStatus =
  | 'PENDING'
  | 'SENT'
  | 'RECEIVED'
  | 'RUNNING'
  | 'COMPLETED'
  | 'ERROR';

export interface ExecuteTestCaseRequest {
  readonly nodeId?: string;
}

export interface TestExecutionResponse {
  readonly executionId: string;
  readonly testCaseId: string;
  readonly nodeId: string;
  readonly status: ExecutionStatus;
  readonly createdAt: string;
  readonly sentAt: string | null;
}

export interface ExecutionStatusPayload {
  readonly sourceNodeId: string;
  readonly targetId: string;
  readonly expectedResult: ExpectedResult | null;
  readonly observedResult: ExpectedResult | null;
  readonly status: ExecutionStatus;
}

export interface ExecutionStatusChangedEvent {
  readonly eventType: 'execution.status.changed';
  readonly version: number;
  readonly occurredAt: string;
  readonly auditId: string | null;
  readonly executionId: string | null;
  readonly testCaseId: string | null;
  readonly nodeId: string;
  readonly payload: ExecutionStatusPayload;
}

export interface ExecutionTimelineStep {
  readonly status: ExecutionStatus;
  readonly label: string;
  readonly description: string;
  readonly timestamp?: string;
  readonly isCurrent: boolean;
  readonly isCompleted: boolean;
  readonly isFailed: boolean;
}

export interface DashboardTestCaseExecutionRecord {
  readonly testCaseId: string;
  readonly executionId: string | null;
  readonly nodeId: string;
  readonly status: ExecutionStatus;
  readonly expectedResult: ExpectedResult | null;
  readonly observedResult: ExpectedResult | null;
  readonly evaluation: EvaluationResult | null;
  readonly updatedAt: string;
}

export interface DashboardTestCaseItem extends TestCase {
  readonly executionId: string | null;
  readonly executionStatus: ExecutionStatus | 'IDLE';
  readonly observedResult: ExpectedResult | null;
  readonly evaluation: EvaluationResult | null;
  readonly lastUpdatedAt: string | null;
}
