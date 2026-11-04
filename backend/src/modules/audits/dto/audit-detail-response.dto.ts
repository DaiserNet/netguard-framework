import type { AuditFinding, FindingsSummary } from '../domain/finding.types';
import type { AuditSummaryResponseDto } from './audit-summary-response.dto';

export interface AuditMetricsDto {
  averageRttMs: number | null;
  minRttMs: number | null;
  maxRttMs: number | null;
  totalDurationMs: number | null;
}

export interface TestCaseInAuditDto {
  id: string;
  sourceNodeId: string;
  targetId: string;
  targetName?: string;
  targetIp: string | null;
  protocol: string;
  port: number | null;
  vector: string;
  expectedResult: string;
  latestExecution: {
    executionId: string;
    status: string;
    evaluation: string | null;
    evaluatedAt: string | null;
    durationMs: number | null;
  } | null;
}

export interface AuditDetailResponseDto {
  campaign: AuditSummaryResponseDto;
  metrics: AuditMetricsDto;
  findingsSummary: FindingsSummary;
  findings: AuditFinding[];
  cases: TestCaseInAuditDto[];
}
