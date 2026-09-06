import { publishRealtime, type RealtimeEventPublisherPort } from '../../../shared/application/ports/realtime-event-publisher.port';
import type { EvaluateExecutionPort } from './evaluate-execution.use-case';
import type { TelemetryRepository } from '../../test-cases/application/ports/telemetry.repository';
import { AuditEvidenceConsistencyError } from '../domain/audit-evidence';
import type { StoreAuditEvidenceInput, StoreAuditEvidencePort } from './ports/store-audit-evidence.port';

export class StoreAuditEvidenceUseCase implements StoreAuditEvidencePort {
  constructor(private readonly telemetry: TelemetryRepository, private readonly evaluation: EvaluateExecutionPort, private readonly realtime?: RealtimeEventPublisherPort) {}

  async execute({ event, execution, testCase }: StoreAuditEvidenceInput): Promise<void> {
    if (event.executionId !== execution.executionId || execution.testCaseId !== testCase.id
      || execution.nodeId !== event.sourceNodeId || event.sourceNodeId !== testCase.sourceNodeId
      || event.auditId !== testCase.auditId || event.targetId !== testCase.targetId
      || event.vector !== testCase.vector) throw new AuditEvidenceConsistencyError();
    const inserted = await this.telemetry.append(event, {
      auditId: testCase.auditId, executionId: execution.executionId, testCaseId: testCase.id,
      nodeId: execution.nodeId, sourceNodeId: testCase.sourceNodeId, targetId: testCase.targetId,
      protocol: testCase.protocol, port: testCase.port, vector: testCase.vector,
      expectedResult: testCase.expectedResult, executionCreatedAt: execution.createdAt,
      sentAt: execution.sentAt, durationMs: event.durationMs ?? null,
    });
    if (inserted !== false) await publishRealtime(this.realtime, { version: 1, eventType: 'evidence.stored',
      occurredAt: event.receivedAt.toISOString(), auditId: testCase.auditId,
      executionId: execution.executionId, testCaseId: testCase.id, nodeId: execution.nodeId,
      payload: { sourceNodeId: testCase.sourceNodeId, targetId: testCase.targetId,
        expectedResult: testCase.expectedResult, observedResult: event.observedResult,
        status: execution.status, timestamp: event.timestamp.toISOString() } });
    await this.evaluation.execute(execution.executionId);
  }
}

