import { StoreAuditEvidenceUseCase } from '../../src/modules/audits/application/store-audit-evidence.use-case';
import { event, execution, testCase } from './fixtures/audit-evidence.fixture';

describe('HU-013 to HU-014', () => {
  it('evaluates only after storage succeeds, including redelivery for recovery', async () => {
    const append = jest.fn().mockResolvedValue(undefined);
    const evaluate = jest.fn().mockResolvedValue(undefined);
    const store = new StoreAuditEvidenceUseCase({ append }, { execute: evaluate });
    await store.execute({ event, execution, testCase });
    await store.execute({ event, execution, testCase });
    expect(evaluate).toHaveBeenNthCalledWith(1, execution.executionId);
    expect(evaluate).toHaveBeenCalledTimes(2);
    expect(append.mock.invocationCallOrder[0]).toBeLessThan(evaluate.mock.invocationCallOrder[0]!);
  });
  it('does not evaluate uncorrelatable evidence or failed storage', async () => {
    const append = jest.fn().mockRejectedValue(new Error('storage failed'));
    const evaluate = jest.fn();
    const store = new StoreAuditEvidenceUseCase({ append }, { execute: evaluate });
    await expect(store.execute({ event: { ...event, executionId: 'wrong' }, execution, testCase })).rejects.toThrow();
    await expect(store.execute({ event, execution, testCase })).rejects.toThrow('storage failed');
    expect(evaluate).not.toHaveBeenCalled();
  });
  it('retries evaluation after a failure without suppressing redelivery', async () => {
    const append = jest.fn().mockResolvedValue(undefined);
    const evaluate = jest.fn().mockRejectedValueOnce(new Error('evaluation failed')).mockResolvedValue(undefined);
    const store = new StoreAuditEvidenceUseCase({ append }, { execute: evaluate });
    await expect(store.execute({ event, execution, testCase })).rejects.toThrow('evaluation failed');
    await expect(store.execute({ event, execution, testCase })).resolves.toBeUndefined();
    expect(evaluate).toHaveBeenCalledTimes(2);
  });
});
