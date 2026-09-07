import { PrismaAuditHistoryRepository } from '../../src/modules/audits/infrastructure/persistence/prisma-audit-history.repository';
import type { PrismaService } from '../../src/shared/infrastructure/persistence/prisma.service';
import type { Prisma } from '../../src/generated/prisma/client';

describe('PrismaAuditHistoryRepository', () => {
  const queryRaw = jest.fn<Promise<unknown[]>, [Prisma.Sql]>();
  const repository = new PrismaAuditHistoryRepository({ $queryRaw: queryRaw } as unknown as PrismaService);
  const first = { auditId: 'new', createdAt: new Date('2026-09-06T00:00:00Z'), total: 3n,
    nodeIds: ['node-1', 'node-2'], testCaseCount: 2n, executionCount: 5n, passCount: 2n, failCount: 1n, errorCount: 1n };
  beforeEach(() => queryRaw.mockReset());

  it('projects complete audit summaries, preserves order and never fetches evidence or writes', async () => {
    queryRaw.mockResolvedValue([first, { ...first, auditId: 'old', createdAt: new Date('2026-09-01T00:00:00Z') }]);
    const response = await repository.list({ page: 1, pageSize: 2 });
    expect(response).toEqual({ total: 3, page: 1, pageSize: 2, items: [
      { auditId: 'new', createdAt: first.createdAt, nodeIds: first.nodeIds, testCaseCount: 2, executionCount: 5, results: { PASS: 2, FAIL: 1, ERROR: 1 } },
      { auditId: 'old', createdAt: new Date('2026-09-01T00:00:00Z'), nodeIds: first.nodeIds, testCaseCount: 2, executionCount: 5, results: { PASS: 2, FAIL: 1, ERROR: 1 } },
    ] });
    const sql = queryRaw.mock.calls[0]![0].text;
    expect(sql).toMatch(/ORDER BY created_at DESC, audit_id ASC/);
    expect(sql).toContain('COUNT(DISTINCT c.id)');
    expect(sql).toContain('MIN(created_at)');
    expect(sql).not.toMatch(/audit_evidence|telemetry_events|details|INSERT|UPDATE|DELETE/i);
    expect(queryRaw).toHaveBeenCalledTimes(1);
  });

  it.each(['PASS', 'FAIL', 'ERROR'] as const)('binds combined filters with %s and offset, without SQL interpolation', async evaluation => {
    queryRaw.mockResolvedValue([]);
    const from = new Date('2026-09-01T00:00:00Z'), to = new Date('2026-09-06T00:00:00Z');
    const nodeId = "node' OR TRUE --";
    await repository.list({ from, to, nodeId, evaluation, page: 3, pageSize: 10 });
    const query = queryRaw.mock.calls[0]![0];
    expect(query.values).toEqual([from, to, nodeId, evaluation, 10, 20]);
    expect(query.text).not.toContain(nodeId);
    expect(query.text).toMatch(/AND a.created_at >=/);
    expect(query.text).toMatch(/AND a.created_at <=/);
    expect(query.text.match(/AND EXISTS/g)).toHaveLength(2);
    expect(query.text).toContain('e.evaluation =');
  });

  it.each([0n, 3n])('retains total %s on an empty/out-of-range page', async total => {
    queryRaw.mockResolvedValue([{ total, auditId: null, createdAt: null, nodeIds: null, testCaseCount: null,
      executionCount: null, passCount: null, failCount: null, errorCount: null }]);
    await expect(repository.list({ page: 9, pageSize: 20 })).resolves.toEqual({ items: [], total: Number(total), page: 9, pageSize: 20 });
  });

  it('includes unexecuted cases with zero stored results', async () => {
    queryRaw.mockResolvedValue([{ ...first, executionCount: 0n, passCount: 0n, failCount: 0n, errorCount: 0n }]);
    expect((await repository.list({ page: 1, pageSize: 20 })).items[0]).toMatchObject({
      executionCount: 0, results: { PASS: 0, FAIL: 0, ERROR: 0 },
    });
  });

  it('propagates database failures', async () => {
    const error = new Error('database unavailable');
    queryRaw.mockRejectedValue(error);
    await expect(repository.list({ page: 1, pageSize: 20 })).rejects.toBe(error);
  });
});
