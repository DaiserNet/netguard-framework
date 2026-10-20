import { TestCase } from '../../../src/modules/test-cases/domain/entities/test-case';
import { ExpectedResult } from '../../../src/modules/test-cases/domain/enums/expected-result';
import { TestVector } from '../../../src/modules/test-cases/domain/enums/test-vector';
import { ExecutionStatus } from '../../../src/modules/test-cases/domain/test-execution';
import type { AuditEvidenceSnapshot, AuditRecord } from '../../../src/modules/audits/domain/audit-evidence';
export const createdAt = new Date('2026-09-06T12:00:00Z');
export const testCase = new TestCase({ id: '57d79b29-e85d-4f7f-a63e-f1b9b1d9df30', auditId: 'AUD-001',
  sourceNodeId: 'ESP32-01', targetId: 'TARGET-01', protocol: 'TCP', port: 443,
  vector: TestVector.CONNECTIVITY, expectedResult: ExpectedResult.BLOCKED, createdAt });
export const execution = { executionId: '47d79b29-e85d-4f7f-a63e-f1b9b1d9df30', testCaseId: testCase.id,
  nodeId: testCase.sourceNodeId, status: ExecutionStatus.SENT, createdAt, sentAt: createdAt, updatedAt: createdAt, errorCode: null };
export const event = { executionId: execution.executionId, auditId: testCase.auditId,
  sourceNodeId: testCase.sourceNodeId, targetId: testCase.targetId, vector: testCase.vector,
  observedResult: ExpectedResult.ALLOWED, timestamp: new Date('2026-09-06T12:00:02Z'),
  receivedAt: new Date('2026-09-06T12:00:03Z'), durationMs: 123,
  details: { response: { latencyMs: 8 }, ports: [443], error: null } };
export const snapshot: AuditEvidenceSnapshot = { auditId: testCase.auditId, executionId: execution.executionId,
  testCaseId: testCase.id, nodeId: execution.nodeId, sourceNodeId: testCase.sourceNodeId,
  targetId: testCase.targetId, protocol: testCase.protocol, port: testCase.port, vector: testCase.vector,
  expectedResult: testCase.expectedResult, executionCreatedAt: execution.createdAt, sentAt: execution.sentAt,
  durationMs: event.durationMs };
export function auditFixture(): AuditRecord {
  return { auditId: testCase.auditId, testCases: [{ ...testCase, executions: [{ ...execution, evidence: [{
    ...snapshot, telemetryId: '67d79b29-e85d-4f7f-a63e-f1b9b1d9df30', eventId: null,
    observedResult: event.observedResult, timestamp: event.timestamp, receivedAt: event.receivedAt, details: event.details,
  }] }] }] };
}

