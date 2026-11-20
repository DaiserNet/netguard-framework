export interface AuditCountsDto {
  pass: number;
  fail: number;
  error: number;
  pending: number;
}

export interface AuditSummaryResponseDto {
  auditId: string;
  totalCases: number;
  totalExecutions: number;
  summary: AuditCountsDto;
  complianceRate: number;
  status: 'COMPLIANT' | 'NON_COMPLIANT' | 'IN_PROGRESS' | 'NOT_STARTED' | 'EVALUATING';
  sourceNodes: string[];
  nodeTypes?: string[];
  vectors?: string[];
  pcapEvidenceCount?: number;
  targets: string[];
  createdAt: string;
  lastExecutionAt: string | null;
}
