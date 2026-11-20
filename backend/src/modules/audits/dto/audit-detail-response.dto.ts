import type { AuditFinding, FindingsSummary } from '../domain/finding.types';
import type { AuditSummaryResponseDto } from './audit-summary-response.dto';

export interface PcapEvidenceReferenceDto {
  id: string;
  fileName: string;
  fileSizeBytes: number;
  sha256Hash: string;
  status: string;
  mimeType: string;
  createdAt: string;
  downloadUrl: string;
}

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
    nodeId?: string;
    nodeType?: string;
    architecture?: string | null;
    capabilities?: string[];
    vector?: string;
    status: string;
    evaluation: string | null;
    observedResult?: string | null;
    diagnostic?: string | null;
    forensicNote?: string | null;
    portObservations?: unknown[];
    dnsDetails?: unknown;
    tlsDetails?: unknown;
    pcapEvidences?: PcapEvidenceReferenceDto[];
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
