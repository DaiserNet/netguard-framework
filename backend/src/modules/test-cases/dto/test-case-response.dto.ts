import { Evaluation, ExecutionStatus, ExpectedResult, TestVector } from '../../../generated/prisma/client';

export interface AuditCommandPayload {
  command: 'RUN_AUDIT';
  executionId: string;
  testCaseId: string;
  auditId: string;
  nodeId: string;
  vector: TestVector;
  targetId: string;
  targetIp: string;
  protocol: string;
  port: number | null;
  parameters: {
    timeoutMs: number;
    [key: string]: unknown;
  };
  timestamp: string;
}

export interface TestCaseResponseDto {
  id: string;
  auditId: string;
  sourceNodeId: string;
  targetId: string;
  targetIp: string | null;
  targetName?: string;
  protocol: string;
  port: number | null;
  vector: TestVector;
  expectedResult: ExpectedResult;
  createdAt: string;
}

export interface TestExecutionResponseDto {
  executionId: string;
  testCaseId: string;
  nodeId: string;
  status: ExecutionStatus;
  sentAt: string | null;
  createdAt: string;
  command: AuditCommandPayload;
}
