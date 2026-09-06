import type { ExpectedResult } from '../../../test-cases/domain/enums/expected-result';
import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../../shared/infrastructure/persistence/prisma.service';
import type { ExecutionEvaluationRepository, EvaluationContext, EvaluationDecision, PersistedEvaluation } from '../../application/ports/execution-evaluation.repository';

@Injectable()
export class PrismaExecutionEvaluationRepository implements ExecutionEvaluationRepository {
  constructor(private readonly prisma: PrismaService) {}

  async evaluateLocked(executionId: string, decide: (context: EvaluationContext | null) => EvaluationDecision): Promise<PersistedEvaluation | void> {
    return this.prisma.$transaction(async tx => {
      // Lock before reading so the stored decision uses serialized persisted inputs.
      await tx.$queryRaw`SELECT execution_id FROM test_executions WHERE execution_id = ${executionId}::uuid FOR UPDATE`;
      const execution = await tx.testExecution.findUnique({
        where: { executionId },
        include: { testCase: true, telemetryEvents: {
          orderBy: [{ timestamp: 'desc' }, { receivedAt: 'desc' }, { id: 'desc' }],
          take: 1, include: { evidence: true },
        } },
      });
      const event = execution?.telemetryEvents[0];
      const evidence = event?.evidence;
      const decision = decide(execution ? {
        status: execution.status,
        expectedResult: evidence?.expectedResult,
        observedResult: event?.observedResult,
        telemetryId: evidence?.telemetryId ?? null,
      } : null);
      if (execution?.evaluation === decision.evaluation
        && execution.evaluationTelemetryId === decision.evaluationTelemetryId) return;
      await tx.testExecution.update({ where: { executionId }, data: decision });
      if (!execution) return;
      return {
        auditId: evidence?.auditId ?? execution.testCase.auditId,
        executionId, testCaseId: execution.testCaseId, nodeId: execution.nodeId,
        evaluatedAt: decision.evaluatedAt,
        payload: { sourceNodeId: evidence?.sourceNodeId ?? execution.testCase.sourceNodeId,
          targetId: evidence?.targetId ?? execution.testCase.targetId,
          expectedResult: (evidence?.expectedResult ?? execution.testCase.expectedResult) as ExpectedResult,
          observedResult: decision.evaluationTelemetryId === null ? null : (event?.observedResult ?? null) as ExpectedResult | null,
          status: execution.status, evaluation: decision.evaluation },
      };
    });
  }
}
