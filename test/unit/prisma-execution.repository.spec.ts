import { PrismaExecutionRepository } from '../../src/modules/test-cases/infrastructure/persistence/prisma-execution.repository';
import type { PrismaService } from '../../src/shared/infrastructure/persistence/prisma.service';
import { ExecutionConflictError, type TestExecution } from '../../src/modules/test-cases/domain/test-execution';

describe('PrismaExecutionRepository', () => {
  const now = new Date('2026-09-06T12:00:00Z');
  const execution: TestExecution = {
    executionId: '47d79b29-e85d-4f7f-a63e-f1b9b1d9df30', testCaseId: '47d79b29-e85d-4f7f-a63e-f1b9b1d9df31',
    nodeId: 'ESP32-01', status: 'PENDING', createdAt: now, updatedAt: now, sentAt: null, errorCode: null,
  };
  const claim = jest.fn();
  const create = jest.fn();
  const update = jest.fn();
  const tx = { esp32Node: { updateMany: claim }, testExecution: { create } };
  const transaction = jest.fn((action: (client: typeof tx) => Promise<void>) => action(tx));
  const repository = new PrismaExecutionRepository({
    $transaction: transaction, testExecution: { update },
  } as unknown as PrismaService);

  beforeEach(() => {
    claim.mockResolvedValue({ count: 1 });
    create.mockResolvedValue(execution);
    update.mockResolvedValue({ ...execution, status: 'SENT', sentAt: now });
  });

  it('claims ACTIVE -> EXECUTING and creates execution in the same transaction without changing activity', async () => {
    await repository.reserve(execution);
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(claim).toHaveBeenCalledWith({
      where: { nodeId: 'ESP32-01', status: 'ACTIVE' }, data: { status: 'EXECUTING', errorReason: null },
    });
    expect(create).toHaveBeenCalledWith({ data: execution });
  });

  it('aborts a lost claim before inserting an execution', async () => {
    claim.mockResolvedValue({ count: 0 });
    await expect(repository.reserve(execution)).rejects.toBeInstanceOf(ExecutionConflictError);
    expect(create).not.toHaveBeenCalled();
  });

  it('propagates insertion failure out of the transaction for rollback', async () => {
    create.mockRejectedValueOnce(new Error('insert failed'));
    await expect(repository.reserve(execution)).rejects.toThrow('insert failed');
  });

  it('persists SENT only from PENDING with sent_at', async () => {
    await repository.markSent(execution.executionId, now);
    expect(update).toHaveBeenCalledWith({
      where: { executionId: execution.executionId, status: 'PENDING' },
      data: { status: 'SENT', sentAt: now, updatedAt: now },
    });
  });

  it('persists a controlled ERROR without pretending delivery was confirmed', async () => {
    await repository.markError(execution.executionId, 'MQTT_DELIVERY_UNCONFIRMED', now);
    expect(update).toHaveBeenCalledWith({
      where: { executionId: execution.executionId, status: 'PENDING' },
      data: { status: 'ERROR', errorCode: 'MQTT_DELIVERY_UNCONFIRMED', updatedAt: now },
    });
  });
});
