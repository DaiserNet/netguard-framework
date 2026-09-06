import { StoreAuditEvidenceUseCase } from '../../src/modules/audits/application/store-audit-evidence.use-case';
import { AuditEvidenceConsistencyError } from '../../src/modules/audits/domain/audit-evidence';
import { event, execution, testCase, snapshot } from './fixtures/audit-evidence.fixture';

describe('StoreAuditEvidenceUseCase', () => {
  it('atomically delegates all correlated metadata and preserves differing expected/observed in the immutable snapshot', async () => {
    const append = jest.fn().mockResolvedValue(undefined);
    await new StoreAuditEvidenceUseCase({ append }, { execute: jest.fn().mockResolvedValue(undefined) }).execute({ event, execution, testCase });
    expect(append).toHaveBeenCalledWith(event, snapshot);
    expect(snapshot.expectedResult).toBe('BLOCKED');
    expect(event.observedResult).toBe('ALLOWED');
    expect(snapshot).not.toHaveProperty('verdict');
  });
  it('preserves unknown duration as null rather than inferring a measurement across clocks', async () => {
    const append = jest.fn().mockResolvedValue(undefined);
    await new StoreAuditEvidenceUseCase({ append }, { execute: jest.fn().mockResolvedValue(undefined) }).execute({ event: { ...event, durationMs: undefined }, execution, testCase });
    expect(append).toHaveBeenCalledWith(expect.anything(), { ...snapshot, durationMs: null });
  });
  it.each([
    { executionId: 'other' }, { auditId: 'other' }, { sourceNodeId: 'other' }, { targetId: 'other' },
  ])('rejects inconsistent event relations %p before persisting', async change => {
    const append = jest.fn();
    await expect(new StoreAuditEvidenceUseCase({ append }, { execute: jest.fn().mockResolvedValue(undefined) }).execute({ event: { ...event, ...change }, execution, testCase }))
      .rejects.toBeInstanceOf(AuditEvidenceConsistencyError);
    expect(append).not.toHaveBeenCalled();
  });
  it('preserves separate execution snapshots', async () => {
    const append = jest.fn().mockResolvedValue(undefined);
    const store = new StoreAuditEvidenceUseCase({ append }, { execute: jest.fn().mockResolvedValue(undefined) });
    await store.execute({ event, execution, testCase });
    await store.execute({ event: { ...event, executionId: 'second' }, execution: { ...execution, executionId: 'second' }, testCase });
    expect(append.mock.calls).toEqual([[event, snapshot], [{ ...event, executionId: 'second' }, { ...snapshot, executionId: 'second' }]]);
  });
  it('propagates repository failures to the controlled input adapter', async () => {
    const error = new Error('database unavailable');
    await expect(new StoreAuditEvidenceUseCase({ append: jest.fn().mockRejectedValue(error) }, { execute: jest.fn() })
      .execute({ event, execution, testCase })).rejects.toBe(error);
  });
});

