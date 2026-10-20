import type { RealtimeCorrelation, ResultPayload } from '../../../../shared/application/ports/realtime-event-publisher.port';
import type { Evaluation } from '../../domain/audit-evaluation';
import type { ExecutionStatus } from '../../../test-cases/domain/test-execution';

export const EXECUTION_EVALUATION_REPOSITORY = Symbol('EXECUTION_EVALUATION_REPOSITORY');

export interface EvaluationContext {
  readonly status: ExecutionStatus;
  readonly expectedResult: unknown;
  readonly observedResult: unknown;
  readonly telemetryId: string | null;
}
export interface EvaluationDecision {
  readonly evaluation: Evaluation;
  readonly evaluatedAt: Date;
  readonly evaluationTelemetryId: string | null;
}
export interface PersistedEvaluation extends RealtimeCorrelation {
  readonly payload: ResultPayload & { readonly evaluation: Evaluation };
  readonly evaluatedAt: Date;
}
export interface ExecutionEvaluationRepository {
  /** Serialize evaluation per execution, read persisted inputs, and atomically save the decision.
   * Identical classification and source preserve the original evaluatedAt.
   * The callback owns all business rules; missing executions are passed as null.
   */
  evaluateLocked(executionId: string, decide: (context: EvaluationContext | null) => EvaluationDecision): Promise<PersistedEvaluation | void>;
}
