import { ExecutionStatus } from '../../dashboard/models/execution.model';
import { EvaluationResult } from '../../realtime/models/realtime-event.model';
import { ExpectedResult, TestVector } from '../../test-cases/models/test-case.model';

export interface AuditResultsSummary {
  readonly PASS: number;
  readonly FAIL: number;
  readonly ERROR: number;
}

export interface AuditHistoryItem {
  readonly auditId: string;
  readonly createdAt: string;
  readonly nodeIds: string[];
  readonly testCaseCount: number;
  readonly executionCount: number;
  readonly results: AuditResultsSummary;
}

export interface AuditHistoryResponse {
  readonly items: AuditHistoryItem[];
  readonly total: number;
  readonly page: number;
  readonly pageSize: number;
}

export interface AuditHistoryFilters {
  readonly from?: string;
  readonly to?: string;
  readonly nodeId?: string;
  readonly evaluation?: 'ALL' | EvaluationResult;
  readonly page: number;
  readonly pageSize: number;
}

export interface AuditExecutionEvidence {
  readonly telemetryId: string;
  readonly eventId: string;
  readonly auditId: string;
  readonly executionId: string;
  readonly testCaseId: string;
  readonly nodeId: string;
  readonly sourceNodeId: string;
  readonly targetId: string;
  readonly protocol: string;
  readonly port: number | null;
  readonly vector: string;
  readonly expectedResult: ExpectedResult;
  readonly observedResult: ExpectedResult;
  readonly executionCreatedAt: string;
  readonly sentAt: string | null;
  readonly timestamp: string;
  readonly receivedAt: string;
  readonly durationMs: number;
  readonly details?: unknown;
}

export interface AuditExecutionDetail {
  readonly diagnostic?: string | null;
  readonly forensicNote?: string | null;
  readonly portObservations?: unknown[];
  readonly dnsDetails?: unknown;
  readonly tlsDetails?: unknown;
  readonly pcapEvidences?: import('../../edge/edge-api.service').PcapEvidence[];
  readonly executionId: string;
  readonly testCaseId: string;
  readonly nodeId: string;
  readonly sourceNodeId: string;
  readonly targetId: string;
  readonly expectedResult: ExpectedResult;
  readonly observedResult: ExpectedResult | null;
  readonly durationMs: number | null;
  readonly updatedAt: string;
  readonly evaluation: EvaluationResult | null;
  readonly evaluatedAt: string | null;
  readonly evaluationTelemetryId: string | null;
  readonly status: ExecutionStatus;
  readonly createdAt: string;
  readonly sentAt: string | null;
  readonly evidence: AuditExecutionEvidence[];
}

export interface AuditTestCaseDetail {
  readonly id: string;
  readonly auditId: string;
  readonly sourceNodeId: string;
  readonly targetId: string;
  readonly protocol: string;
  readonly port: number | null;
  readonly vector: TestVector | string;
  readonly expectedResult: ExpectedResult;
  readonly createdAt: string;
  readonly executions: AuditExecutionDetail[];
}

export interface AuditDetail {
  readonly auditId: string;
  readonly testCases: AuditTestCaseDetail[];
}

export interface AuditFindingItem {
  readonly id: string;
  readonly testCaseId: string;
  readonly executionId: string | null;
  readonly sourceNodeId: string;
  readonly targetId: string;
  readonly vector: TestVector | string;
  readonly protocol: string;
  readonly port: number | null;
  readonly exposedPortLabel: string;
  readonly isPortExposed: boolean;
  readonly serviceBanner: string;
  readonly expectedResult: ExpectedResult;
  readonly observedResult: ExpectedResult | null;
  readonly evaluation: EvaluationResult | null;
  readonly status: ExecutionStatus | 'PENDING';
  readonly durationMs: number | null;
  readonly securityRecommendation: string;
}
