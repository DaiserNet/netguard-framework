import type { ExecutionStatus, TestExecution } from '../../../domain/test-execution';

export interface TestExecutionResponse {
  executionId: string;
  testCaseId: string;
  nodeId: string;
  status: ExecutionStatus;
  createdAt: string;
  sentAt: string | null;
}

export function toTestExecutionResponse(execution: TestExecution): TestExecutionResponse {
  return {
    executionId: execution.executionId,
    testCaseId: execution.testCaseId,
    nodeId: execution.nodeId,
    status: execution.status,
    createdAt: execution.createdAt.toISOString(),
    sentAt: execution.sentAt?.toISOString() ?? null,
  };
}
