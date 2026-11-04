import type { AuditFinding, FindingsSummary } from '../domain/finding.types';

export interface ReportMetadataDto {
  auditId: string;
  generatedAt: string;
  framework: string;
  laboratory: string;
  evaluatorEngine: string;
}

export interface ReportExecutiveSummaryDto {
  postureGrade: string;
  compliancePercentage: number;
  overallVerdict: 'COMPLIANT' | 'NON_COMPLIANT' | 'PARTIAL';
  riskLevel: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  totalCases: number;
  totalExecutions: number;
  passCount: number;
  failCount: number;
  errorCount: number;
  totalProbesUsed: number;
}

export interface TargetPostureDto {
  targetId: string;
  targetName?: string;
  targetIp: string | null;
  totalTests: number;
  passed: number;
  failed: number;
  complianceRate: number;
}

export interface AuditReportResponseDto {
  metadata: ReportMetadataDto;
  executiveSummary: ReportExecutiveSummaryDto;
  findingsSummary: FindingsSummary;
  targetMatrix: TargetPostureDto[];
  detailedFindings: AuditFinding[];
  immutableEvidenceHash: string;
  recommendations: string[];
}
