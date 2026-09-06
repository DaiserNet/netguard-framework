import { EvaluateExecutionUseCase } from '../../src/modules/audits/application/evaluate-execution.use-case';
import type { EvaluationContext, EvaluationDecision } from '../../src/modules/audits/application/ports/execution-evaluation.repository';
import { EvaluationExecutionNotFoundError } from '../../src/modules/audits/domain/audit-evaluation';

describe('EvaluateExecutionUseCase', () => {
  const now = new Date('2026-09-06T14:00:00Z');
  const context: EvaluationContext = { status: 'SENT', expectedResult: 'BLOCKED', observedResult: 'BLOCKED', telemetryId: 'event' };
  it.each([
    [context, 'PASS'],
    [{ ...context, observedResult: 'ALLOWED' }, 'FAIL'],
    [{ ...context, observedResult: undefined }, 'ERROR'],
    [{ ...context, expectedResult: undefined }, 'ERROR'],
    [{ ...context, status: 'ERROR' as const }, 'ERROR'],
    [{ ...context, telemetryId: null }, 'ERROR'],
  ])('saves a decision from persisted inputs %p', async (input, result) => {
    const save = jest.fn();
    const evaluateLocked = jest.fn((_id: string, decide: (c: EvaluationContext) => EvaluationDecision) => {
      save(decide(input));
      return Promise.resolve();
    });
    await new EvaluateExecutionUseCase({ evaluateLocked }, { now: () => now }).execute('execution');
    expect(evaluateLocked).toHaveBeenCalledWith('execution', expect.any(Function));
    expect(save).toHaveBeenCalledWith({ evaluation: result, evaluatedAt: now, evaluationTelemetryId: input.telemetryId });
  });
  it('records invalid telemetry as ERROR without pointing to an older valid event', async () => {
    const save = jest.fn();
    const evaluateLocked = jest.fn((_id: string, decide: (c: EvaluationContext) => EvaluationDecision) => {
      save(decide(context));
      return Promise.resolve();
    });
    await new EvaluateExecutionUseCase({ evaluateLocked }, { now: () => now }).execute('execution', false);
    expect(save).toHaveBeenCalledWith({ evaluation: 'ERROR', evaluatedAt: now, evaluationTelemetryId: null });
  });
  it('rejects a nonexistent execution without a fictitious evaluation', async () => {
    const evaluateLocked = jest.fn((_id: string, decide: (c: null) => EvaluationDecision) => {
      decide(null);
      return Promise.resolve();
    });
    await expect(new EvaluateExecutionUseCase({ evaluateLocked }, { now: () => now }).execute('missing'))
      .rejects.toBeInstanceOf(EvaluationExecutionNotFoundError);
  });
  it('propagates persistence failure to the existing controlled adapter', async () => {
    const error = new Error('unavailable');
    const evaluateLocked = jest.fn().mockRejectedValue(error);
    await expect(new EvaluateExecutionUseCase({ evaluateLocked }, { now: () => now }).execute('execution')).rejects.toBe(error);
  });
});
