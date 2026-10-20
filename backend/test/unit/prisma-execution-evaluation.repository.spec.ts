import { PrismaExecutionEvaluationRepository } from '../../src/modules/audits/infrastructure/persistence/prisma-execution-evaluation.repository';
import { EvaluateExecutionUseCase } from '../../src/modules/audits/application/evaluate-execution.use-case';
import type { PrismaService } from '../../src/shared/infrastructure/persistence/prisma.service';
import { execution, testCase } from './fixtures/audit-evidence.fixture';

describe('PrismaExecutionEvaluationRepository', () => {
  function setup() {
    const row = { ...execution, testCase, evaluation: null as string | null, evaluatedAt: null as Date | null,
      evaluationTelemetryId: null as string | null,
      telemetryEvents: [{ id: 'event', observedResult: 'BLOCKED', evidence: { telemetryId: 'event', expectedResult: 'BLOCKED' } }] };
    const tx = { $queryRaw: jest.fn().mockResolvedValue([]),
      testExecution: { findUnique: jest.fn().mockImplementation(() => Promise.resolve(row)),
        update: jest.fn().mockImplementation(({ data }: { data: object }) => { Object.assign(row, data); return Promise.resolve(row); }) } };
    const prisma = { $transaction: jest.fn((fn: (value: typeof tx) => Promise<void>) => fn(tx)) };
    const clock = { now: jest.fn(() => new Date('2026-09-06T14:00:00Z')) };
    const publish = jest.fn().mockResolvedValue(undefined);
    const useCase = new EvaluateExecutionUseCase(new PrismaExecutionEvaluationRepository(prisma as unknown as PrismaService), clock, { publish });
    return { row, tx, useCase, clock, publish };
  }
  it('locks before reading, persists once, and preserves timestamp on redelivery', async () => {
    const { row, tx, useCase, clock, publish } = setup();
    await useCase.execute(execution.executionId);
    clock.now.mockReturnValue(new Date('2026-09-06T15:00:00Z'));
    await useCase.execute(execution.executionId);
    expect(tx.testExecution.update).toHaveBeenCalledTimes(1);
    expect(row.evaluation).toBe('PASS');
    expect(publish).toHaveBeenCalledTimes(1);
    expect(publish).toHaveBeenCalledWith(expect.objectContaining({ auditId: testCase.auditId, payload: expect.objectContaining({ evaluation: 'PASS', expectedResult: 'BLOCKED', observedResult: 'BLOCKED' }) as unknown }));
    expect(row.evaluatedAt?.toISOString()).toBe('2026-09-06T14:00:00.000Z');
    expect(tx.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(tx.testExecution.findUnique.mock.invocationCallOrder[0]!);
    expect(tx.testExecution.findUnique).toHaveBeenCalledWith({ where: { executionId: execution.executionId },
      include: { testCase: true, telemetryEvents: { orderBy: [{ timestamp: 'desc' }, { receivedAt: 'desc' }, { id: 'desc' }],
        take: 1, include: { evidence: true } } } });
  });
  it('records a new evidence source even when its verdict is identical', async () => {
    const { row, tx, useCase } = setup();
    await useCase.execute(execution.executionId);
    row.telemetryEvents[0]!.evidence.telemetryId = 'new-event';
    await useCase.execute(execution.executionId);
    expect(tx.testExecution.update).toHaveBeenCalledTimes(2);
    expect(row.evaluationTelemetryId).toBe('new-event');
  });
  it('projects ERROR without evidence from persisted test-case correlation', async () => {
    const { row, useCase, publish } = setup();
    row.telemetryEvents = [];
    await useCase.execute(execution.executionId);
    expect(publish).toHaveBeenCalledWith({ version: 1, eventType: 'audit.evaluated', occurredAt: '2026-09-06T14:00:00.000Z',
      auditId: testCase.auditId, nodeId: execution.nodeId, testCaseId: testCase.id, executionId: execution.executionId,
      payload: { sourceNodeId: testCase.sourceNodeId, targetId: testCase.targetId,
        expectedResult: 'BLOCKED', observedResult: null, status: execution.status, evaluation: 'ERROR' } });
  });
  it('never reuses an older observation for invalid technical telemetry', async () => {
    const { useCase, publish } = setup();
    await useCase.execute(execution.executionId, false);
    expect(publish).toHaveBeenCalledWith(expect.objectContaining({
      payload: expect.objectContaining({ evaluation: 'ERROR', observedResult: null }) as unknown }));
  });
  it('propagates write failure', async () => {
    const { tx, useCase } = setup();
    const error = new Error('unavailable');
    tx.testExecution.update.mockRejectedValueOnce(error);
    await expect(useCase.execute(execution.executionId)).rejects.toBe(error);
  });
});
