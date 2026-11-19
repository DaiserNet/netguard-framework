export type FindingSeverity = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW' | 'INFO';

export interface AuditFinding {
  findingId: string;
  auditId: string;
  testCaseId: string;
  executionId: string;
  targetId: string;
  targetName?: string;
  targetIp?: string | null;
  port?: number | null;
  protocol: string;
  vector: string;
  expectedResult: string;
  observedResult: string;
  verdict: 'PASS' | 'FAIL' | 'ERROR';
  severity: FindingSeverity;
  title: string;
  description: string;
  recommendation: string;
  durationMs?: number | null;
  detectedAt: string;
}

export interface FindingsSummary {
  critical: number;
  high: number;
  medium: number;
  low: number;
  info: number;
  total: number;
}
