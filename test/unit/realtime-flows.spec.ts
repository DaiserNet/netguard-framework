import { EvaluateExecutionUseCase } from '../../src/modules/audits/application/evaluate-execution.use-case';
import type { EvaluationContext, EvaluationDecision, PersistedEvaluation } from '../../src/modules/audits/application/ports/execution-evaluation.repository';
import { StoreAuditEvidenceUseCase } from '../../src/modules/audits/application/store-audit-evidence.use-case';
import { ReceiveTelemetryUseCase } from '../../src/modules/test-cases/application/receive-telemetry.use-case';
import { LoggingNodeStatusEventPublisher } from '../../src/modules/nodes/infrastructure/events/logging-node-status-event-publisher';
import { NodeStatus } from '../../src/modules/nodes/domain/node-status';
import { event, execution, testCase } from './fixtures/audit-evidence.fixture';

describe('HU-015 realtime flows', () => {
  const now = event.receivedAt;
  function evaluationSetup(observedResult: unknown, technicallyValid = true) {
    const publish = jest.fn().mockResolvedValue(undefined);
    const context: EvaluationContext = { status: execution.status, expectedResult: testCase.expectedResult,
      observedResult, telemetryId: 'telemetry' };
    const payload = { sourceNodeId: testCase.sourceNodeId, targetId: testCase.targetId,
      expectedResult: testCase.expectedResult, observedResult: technicallyValid ? event.observedResult : null,
      status: execution.status };
    const evaluateLocked = jest.fn((_id: string, decide: (value: EvaluationContext) => EvaluationDecision): Promise<PersistedEvaluation> => {
      const decision = decide(context);
      return Promise.resolve({ auditId: testCase.auditId, executionId: execution.executionId,
        nodeId: execution.nodeId, testCaseId: testCase.id, evaluatedAt: decision.evaluatedAt,
        payload: { ...payload, observedResult: observedResult === 'BLOCKED' ? testCase.expectedResult : payload.observedResult,
          evaluation: decision.evaluation } });
    });
    const useCase = new EvaluateExecutionUseCase({ evaluateLocked }, { now: () => now }, { publish });
    return { publish, evaluateLocked, useCase };
  }

  it.each([['BLOCKED', true, 'PASS'], ['ALLOWED', true, 'FAIL'], [undefined, false, 'ERROR']] as const)('publishes persisted %s / %s as %s with correlation', async (observed, valid, evaluation) => {
    const { useCase, publish, evaluateLocked } = evaluationSetup(observed, valid);
    await useCase.execute(execution.executionId, valid);
    expect(publish).toHaveBeenCalledWith({ version: 1, eventType: 'audit.evaluated', occurredAt: now.toISOString(),
      auditId: testCase.auditId, executionId: execution.executionId, nodeId: execution.nodeId, testCaseId: testCase.id,
      payload: { sourceNodeId: testCase.sourceNodeId, targetId: testCase.targetId,
        expectedResult: 'BLOCKED', observedResult: observed ?? null, status: 'SENT', evaluation } });
    expect(evaluateLocked.mock.invocationCallOrder[0]).toBeLessThan(publish.mock.invocationCallOrder[0]!);
  });

  it('does not publish before commit, on rollback, or for unchanged decisions', async () => {
    const publish = jest.fn();
    let finish: (value: void) => void = () => undefined;
    const evaluateLocked = jest.fn(() => new Promise<void>(resolve => { finish = resolve; }));
    const useCase = new EvaluateExecutionUseCase({ evaluateLocked }, { now: () => now }, { publish });
    const pending = useCase.execute(execution.executionId);
    expect(publish).not.toHaveBeenCalled();
    finish();
    await pending;
    expect(publish).not.toHaveBeenCalled();
    evaluateLocked.mockRejectedValue(new Error('rollback'));
    await expect(useCase.execute(execution.executionId)).rejects.toThrow('rollback');
    expect(publish).not.toHaveBeenCalled();
  });

  it('keeps a committed evaluation when the realtime port throws synchronously', async () => {
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { useCase, publish } = evaluationSetup('BLOCKED');
    publish.mockImplementation(() => { throw new Error('secret'); });
    await expect(useCase.execute(execution.executionId)).resolves.toBeUndefined();
  });

  function telemetrySetup() {
    const publish = jest.fn().mockResolvedValue(undefined);
    const append = jest.fn().mockResolvedValue(true);
    const evaluate = jest.fn().mockResolvedValue(undefined);
    const store = new StoreAuditEvidenceUseCase({ append }, { execute: evaluate }, { publish });
    const receive = new ReceiveTelemetryUseCase(
      { findById: jest.fn().mockResolvedValue(execution) }, { findById: jest.fn().mockResolvedValue(testCase) },
      { findById: jest.fn().mockResolvedValue({ nodeId: execution.nodeId }) }, store,
      { now: () => now }, { execute: evaluate });
    const input = { ...event, nodeId: execution.nodeId, testCaseId: testCase.id, timestamp: event.timestamp.toISOString() };
    return { publish, append, evaluate, store, receive, input };
  }

  it('publishes valid HU-012 telemetry as evidence.stored after atomic HU-013 persistence', async () => {
    const { receive, input, publish, append, evaluate } = telemetrySetup();
    await receive.execute(input);
    expect(publish).toHaveBeenCalledWith({ version: 1, eventType: 'evidence.stored', occurredAt: now.toISOString(),
      auditId: testCase.auditId, executionId: execution.executionId, testCaseId: testCase.id, nodeId: execution.nodeId,
      payload: { sourceNodeId: testCase.sourceNodeId, targetId: testCase.targetId, expectedResult: 'BLOCKED',
        observedResult: 'ALLOWED', status: 'SENT', timestamp: event.timestamp.toISOString() } });
    expect(append.mock.invocationCallOrder[0]).toBeLessThan(publish.mock.invocationCallOrder[0]!);
    expect(publish.mock.invocationCallOrder[0]).toBeLessThan(evaluate.mock.invocationCallOrder[0]!);
    expect(JSON.stringify(publish.mock.calls)).not.toContain('details');
  });

  it('suppresses invalid telemetry, storage failure and duplicate evidence notifications', async () => {
    const { receive, input, publish, append, evaluate } = telemetrySetup();
    await expect(receive.execute({ ...input, observedResult: 'INVALID' })).rejects.toThrow();
    expect(publish).not.toHaveBeenCalled();
    append.mockRejectedValueOnce(new Error('storage'));
    await expect(receive.execute(input)).rejects.toThrow('storage');
    expect(publish).not.toHaveBeenCalled();
    append.mockResolvedValue(false);
    await receive.execute(input);
    expect(publish).not.toHaveBeenCalled();
    expect(evaluate).toHaveBeenLastCalledWith(execution.executionId);
  });

  it('continues to evaluation when evidence notification fails', async () => {
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { receive, input, publish, evaluate } = telemetrySetup();
    publish.mockRejectedValue(new Error('offline'));
    await expect(receive.execute(input)).resolves.toBeUndefined();
    expect(evaluate).toHaveBeenCalledWith(execution.executionId);
  });

  it('bridges existing HU-005 node events and isolates publisher failure', async () => {
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    const publish = jest.fn().mockRejectedValue(new Error('offline'));
    const adapter = new LoggingNodeStatusEventPublisher({ publish });
    await expect(adapter.publishStatusChanged({ nodeId: execution.nodeId, previousStatus: NodeStatus.ACTIVE,
      status: NodeStatus.INACTIVE, lastActivityAt: now })).resolves.toBeUndefined();
    expect(publish).toHaveBeenCalledWith({ version: 1, eventType: 'node.status.changed', occurredAt: expect.any(String) as unknown,
      auditId: null, executionId: null, testCaseId: null, nodeId: execution.nodeId,
      payload: { previousStatus: 'ACTIVE', status: 'INACTIVE' } });
  });
});
