import type { AuditRecord } from '../../../domain/audit-evidence';

export function toAuditResponse(audit: AuditRecord) {
  return {
    auditId: audit.auditId,
    testCases: audit.testCases.map(testCase => ({
      id: testCase.id, auditId: testCase.auditId, sourceNodeId: testCase.sourceNodeId,
      targetId: testCase.targetId, protocol: testCase.protocol, port: testCase.port,
      vector: testCase.vector, expectedResult: testCase.expectedResult, createdAt: testCase.createdAt.toISOString(),
      executions: testCase.executions.map(execution => {
        // Only the persisted HU-014 evidence reference identifies the evaluated observation.
        // Do not infer an observation from the newest event or recalculate a verdict.
        const selected = execution.evidence.find(evidence => evidence.telemetryId === execution.evaluationTelemetryId);
        return ({
        executionId: execution.executionId, testCaseId: execution.testCaseId, nodeId: execution.nodeId,
        sourceNodeId: selected?.sourceNodeId ?? testCase.sourceNodeId,
        targetId: selected?.targetId ?? testCase.targetId,
        expectedResult: selected?.expectedResult ?? testCase.expectedResult,
        observedResult: selected?.observedResult ?? null,
        durationMs: selected?.durationMs ?? null,
        updatedAt: execution.updatedAt.toISOString(),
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
      }); }),
    })),
  };
}
export type AuditResponse = ReturnType<typeof toAuditResponse>;
