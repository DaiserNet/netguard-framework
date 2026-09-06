import type { AuditRecord } from '../../../domain/audit-evidence';

export function toAuditResponse(audit: AuditRecord) {
  return {
    auditId: audit.auditId,
    testCases: audit.testCases.map(testCase => ({
      id: testCase.id, auditId: testCase.auditId, sourceNodeId: testCase.sourceNodeId,
      targetId: testCase.targetId, protocol: testCase.protocol, port: testCase.port,
      vector: testCase.vector, expectedResult: testCase.expectedResult, createdAt: testCase.createdAt.toISOString(),
      executions: testCase.executions.map(execution => ({
        executionId: execution.executionId, testCaseId: execution.testCaseId, nodeId: execution.nodeId,
        evaluation: execution.evaluation ?? null,
        evaluatedAt: execution.evaluatedAt?.toISOString() ?? null,
        evaluationTelemetryId: execution.evaluationTelemetryId ?? null,
        status: execution.status, createdAt: execution.createdAt.toISOString(), sentAt: execution.sentAt?.toISOString() ?? null,
        evidence: execution.evidence.map(evidence => ({
          telemetryId: evidence.telemetryId, eventId: evidence.eventId, auditId: evidence.auditId,
          executionId: evidence.executionId, testCaseId: evidence.testCaseId, nodeId: evidence.nodeId,
          sourceNodeId: evidence.sourceNodeId, targetId: evidence.targetId, protocol: evidence.protocol,
          port: evidence.port, vector: evidence.vector, expectedResult: evidence.expectedResult,
          observedResult: evidence.observedResult, executionCreatedAt: evidence.executionCreatedAt.toISOString(),
          sentAt: evidence.sentAt?.toISOString() ?? null, timestamp: evidence.timestamp.toISOString(),
          receivedAt: evidence.receivedAt.toISOString(), durationMs: evidence.durationMs, details: evidence.details,
        })),
      })),
    })),
  };
}
export type AuditResponse = ReturnType<typeof toAuditResponse>;

