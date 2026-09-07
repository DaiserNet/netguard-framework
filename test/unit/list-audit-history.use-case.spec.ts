import { ListAuditHistoryUseCase } from '../../src/modules/audits/application/list-audit-history.use-case';
import type { AuditHistoryItem, AuditHistoryPage, AuditHistoryRepository } from '../../src/modules/audits/application/ports/audit-history.repository';
import { InvalidAuditHistoryQueryError } from '../../src/modules/audits/application/queries/audit-history.query';

const recent: AuditHistoryItem = { auditId: 'recent', createdAt: new Date('2026-09-06T12:00:00Z'),
  nodeIds: ['node-1'], testCaseCount: 2, executionCount: 4, results: { PASS: 1, FAIL: 1, ERROR: 1 } };
const older: AuditHistoryItem = { ...recent, auditId: 'older', createdAt: new Date('2026-09-05T12:00:00Z') };

describe('ListAuditHistoryUseCase', () => {
  const list = jest.fn<ReturnType<AuditHistoryRepository['list']>, Parameters<AuditHistoryRepository['list']>>();
  const useCase = new ListAuditHistoryUseCase({ list });
  beforeEach(() => list.mockReset());

  it('returns newest-first results from the ordered read port, defaults and complete metadata', async () => {
    const result: AuditHistoryPage = { items: [recent, older], total: 2, page: 1, pageSize: 20 };
    list.mockResolvedValue(result);
    const actual = await useCase.execute();
    expect(actual.items.map(item => item.auditId)).toEqual(['recent', 'older']);
    expect(actual).toEqual(result);
    expect(list).toHaveBeenCalledWith({ page: 1, pageSize: 20 });
  });

  it.each(['PASS', 'FAIL', 'ERROR'])('passes the persisted %s filter to the port', async evaluation => {
    list.mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 20 });
    await useCase.execute({ evaluation });
    expect(list).toHaveBeenCalledWith(expect.objectContaining({ evaluation }));
  });

  it.each([
    { from: '2026-09-01T00:00:00Z', to: '2026-09-06T23:59:59.123Z' },
    { from: '2026-09-01T00:00:00Z' }, { to: '2026-09-06T23:59:59.123Z' },
  ])('parses inclusive UTC boundaries: %j', async input => {
    await useCase.execute(input);
    expect(list).toHaveBeenCalledWith(expect.objectContaining({
      from: input.from ? new Date(input.from) : undefined,
      to: input.to ? new Date(input.to) : undefined,
    }));
  });

  it('passes nodeId alone', async () => {
    await useCase.execute({ nodeId: 'node-1' });
    expect(list).toHaveBeenCalledWith(expect.objectContaining({ nodeId: 'node-1' }));
  });

  it('combines dates, node and evaluation with explicit pagination', async () => {
    const date = '2026-09-01T00:00:00Z';
    list.mockResolvedValue({ items: [older], total: 2, page: 2, pageSize: 1 });
    const result = await useCase.execute({ from: date, to: date, nodeId: 'node-1', evaluation: 'FAIL', page: '2', pageSize: '1' });
    expect(list).toHaveBeenCalledWith({ from: new Date(date), to: new Date(date), nodeId: 'node-1', evaluation: 'FAIL', page: 2, pageSize: 1 });
    expect(result).toEqual({ items: [older], total: 2, page: 2, pageSize: 1 });
  });

  it.each([
    { page: 0 }, { page: -1 }, { page: 1.5 }, { page: '1.0' }, { page: '' }, { page: '1e2' },
    { page: ['1', '2'] }, { page: null }, { page: true }, { page: 1000001 }, { page: Number.MAX_SAFE_INTEGER },
    { pageSize: 0 }, { pageSize: -1 }, { pageSize: 101 }, { pageSize: 'abc' }, { pageSize: ' 2' },
    { pageSize: NaN }, { pageSize: Infinity }, { pageSize: '0x10' },
    { from: '2026-09-07T00:00:00Z', to: '2026-09-06T00:00:00Z' },
    { from: '2026-02-30T00:00:00Z' }, { from: '2026-09-06' }, { from: '2026-09-06T00:00:00' },
    { to: '2026-09-06T24:00:00Z' }, { to: '2026-09-06T00:00:00-06:00' }, { to: 'invalid' },
    { evaluation: 'UNKNOWN' }, { evaluation: ['PASS'] }, { evaluation: null },
    { nodeId: '' }, { nodeId: ' '.repeat(5) }, { nodeId: 'x'.repeat(51) }, { nodeId: ['node-1'] },
  ])('rejects invalid input before touching the repository: %j', async input => {
    await expect(async () => useCase.execute(input)).rejects.toBeInstanceOf(InvalidAuditHistoryQueryError);
    expect(list).not.toHaveBeenCalled();
  });

  it('never recalculates or mutates summaries, including unevaluated executions', async () => {
    const item = Object.freeze({ ...recent, results: Object.freeze({ PASS: 0, FAIL: 0, ERROR: 0 }) });
    const page = Object.freeze({ items: [item], total: 1, page: 1, pageSize: 20 });
    list.mockResolvedValue(page);
    expect(await useCase.execute()).toBe(page);
    expect(item.results.ERROR).toBe(0);
    expect(list).toHaveBeenCalledTimes(1);
  });

  it('propagates repository errors consistently', async () => {
    const error = new Error('database unavailable');
    list.mockRejectedValue(error);
    await expect(useCase.execute()).rejects.toBe(error);
  });
});
