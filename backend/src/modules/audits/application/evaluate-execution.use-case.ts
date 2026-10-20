import { publishRealtime, type RealtimeEventPublisherPort } from '../../../shared/application/ports/realtime-event-publisher.port';
import type { ClockPort } from '../../nodes/application/ports/clock.port';
import { ExecutionStatus } from '../../test-cases/domain/test-execution';
import { evaluateAuditResult, EvaluationExecutionNotFoundError } from '../domain/audit-evaluation';
import type { ExecutionEvaluationRepository } from './ports/execution-evaluation.repository';

export interface EvaluateExecutionPort {
  execute(executionId: string, technicallyValid?: boolean): Promise<void>;
}

export class EvaluateExecutionUseCase implements EvaluateExecutionPort {
  constructor(private readonly repository: ExecutionEvaluationRepository, private readonly clock: ClockPort, private readonly realtime?: RealtimeEventPublisherPort) {}

  async execute(executionId: string, technicallyValid = true): Promise<void> {
    const saved = await this.repository.evaluateLocked(executionId, context => {
      if (!context) throw new EvaluationExecutionNotFoundError();
      return {
        evaluation: evaluateAuditResult(context.expectedResult, context.observedResult,
          technicallyValid && context.status !== ExecutionStatus.ERROR && context.telemetryId !== null),
        evaluatedAt: this.clock.now(),
        evaluationTelemetryId: technicallyValid ? context.telemetryId : null,
      };
    });
    if (saved) await publishRealtime(this.realtime, { version: 1, eventType: 'audit.evaluated',
      occurredAt: saved.evaluatedAt.toISOString(), auditId: saved.auditId, executionId: saved.executionId,
      testCaseId: saved.testCaseId, nodeId: saved.nodeId, payload: saved.payload });
  }
}
