import type { NodeRepository } from '../../nodes/application/ports/node.repository';
import type { ClockPort } from '../../nodes/application/ports/clock.port';
import { InvalidTelemetryError } from '../domain/telemetry-event';
import { validateTelemetry, validateTelemetryCorrelation, type TelemetryCorrelation } from './contracts/telemetry.contract';
import type { ExecutionRepository } from './ports/execution.repository';
import type { TestCaseRepository } from './ports/test-case.repository';
import type { StoreAuditEvidencePort } from '../../audits/application/ports/store-audit-evidence.port';
import type { EvaluateExecutionPort } from '../../audits/application/evaluate-execution.use-case';

export class ReceiveTelemetryUseCase {
  constructor(
    private readonly executions: Pick<ExecutionRepository, 'findById'>,
    private readonly cases: Pick<TestCaseRepository, 'findById'>,
    private readonly nodes: Pick<NodeRepository, 'findById'>,
    private readonly evidence: StoreAuditEvidencePort,
    private readonly clock: ClockPort,
    private readonly evaluation: EvaluateExecutionPort,
  ) {}

  async execute(input: unknown): Promise<void> {
    let data;
    try { data = validateTelemetry(input); }
    catch (error: unknown) {
      if (!(error instanceof InvalidTelemetryError)) throw error;
      // Invalid observations never become evidence. Require every correlation field
      // and persisted relationship before recording a technical evaluation error.
      const correlation = validateTelemetryCorrelation(input);
      const { execution } = await this.correlate(correlation);
      await this.evaluation.execute(execution.executionId, false);
      throw error;
    }
    const { execution, testCase } = await this.correlate(data);
    await this.evidence.execute({ execution, testCase, event: {
      ...(data.eventId === undefined ? {} : { eventId: data.eventId }),
      ...(data.durationMs === undefined ? {} : { durationMs: data.durationMs }),
      executionId: execution.executionId, auditId: testCase.auditId,
      sourceNodeId: testCase.sourceNodeId, targetId: testCase.targetId,
      vector: testCase.vector, observedResult: data.observedResult,
      timestamp: new Date(data.timestamp), receivedAt: this.clock.now(), details: data.details,
    } });
  }

  private async correlate(data: TelemetryCorrelation) {
    const execution = await this.executions.findById(data.executionId);
    if (!execution) throw new InvalidTelemetryError('EXECUTION_NOT_FOUND');
    if (execution.testCaseId !== data.testCaseId) throw new InvalidTelemetryError('TEST_CASE_MISMATCH');
    if (execution.nodeId !== data.nodeId) throw new InvalidTelemetryError('NODE_MISMATCH');
    const node = await this.nodes.findById(data.nodeId);
    if (!node) throw new InvalidTelemetryError('NODE_NOT_FOUND');
    const testCase = await this.cases.findById(execution.testCaseId);
    if (!testCase) throw new InvalidTelemetryError('TEST_CASE_NOT_FOUND');
    if (testCase.auditId !== data.auditId) throw new InvalidTelemetryError('AUDIT_MISMATCH');
    if (testCase.vector !== data.vector) throw new InvalidTelemetryError('VECTOR_MISMATCH');
    if (testCase.sourceNodeId !== data.sourceNodeId || data.sourceNodeId !== data.nodeId) {
      throw new InvalidTelemetryError('SOURCE_MISMATCH');
    }
    if (testCase.targetId !== data.targetId) throw new InvalidTelemetryError('TARGET_MISMATCH');
    return { execution, testCase };
  }
}
