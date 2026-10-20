import { PrismaTelemetryRepository } from '../../src/modules/test-cases/infrastructure/persistence/prisma-telemetry.repository';
import { PrismaExecutionRepository } from '../../src/modules/test-cases/infrastructure/persistence/prisma-execution.repository';
import type { PrismaService } from '../../src/shared/infrastructure/persistence/prisma.service';
import type { TelemetryEvent } from '../../src/modules/test-cases/domain/telemetry-event';
import type { AuditEvidenceSnapshot } from '../../src/modules/audits/domain/audit-evidence';
import { AuditEvidenceConflictError, AuditEvidenceConsistencyError } from '../../src/modules/audits/domain/audit-evidence';
import { event, snapshot } from './fixtures/audit-evidence.fixture';

describe('Telemetry persistence adapters', () => {
  function setup() {
    type Stored = TelemetryEvent & { eventKey: string; eventDigest: string; evidence: { create: AuditEvidenceSnapshot } };
    const rows = new Map<string, Stored>();
    const create = jest.fn(({ data }: { data: Stored }) => {
      const key = data.executionId + data.eventKey;
      if (rows.has(key)) return Promise.reject(Object.assign(new Error('duplicate'), { code: 'P2002' }));
      rows.set(key, data);
      return Promise.resolve(data);
    });
    const findUnique = jest.fn(({ where }: { where: { executionId_eventKey: { executionId: string; eventKey: string } } }) => {
      const key = where.executionId_eventKey;
      return Promise.resolve(rows.get(key.executionId + key.eventKey) ?? null);
    });
    const repository = new PrismaTelemetryRepository({ telemetryEvent: { create, findUnique } } as unknown as PrismaService);
    return { repository, rows, create, findUnique };
  }
  it('uses an atomic nested create with metadata, JSONB and immutable snapshot', async () => {
    const { repository, create } = setup();
    await expect(repository.append(event, snapshot)).resolves.toBe(true);
    expect(create.mock.calls[0]?.[0].data).toMatchObject({ ...event, evidence: { create: snapshot } });
    expect(create.mock.calls[0]?.[0].data.eventKey).toMatch(/^sha256:/);
    expect(create.mock.calls[0]?.[0].data.eventDigest).toMatch(/^[a-f0-9]{64}$/);
  });
  it('deduplicates canonical JSON despite key order and receipt time changes, preserving first receipt', async () => {
    const { repository, rows } = setup();
    await repository.append(event, snapshot);
    await expect(repository.append({ ...event, receivedAt: new Date(), details: { error: null, ports: [443], response: { latencyMs: 8 } } }, snapshot)).resolves.toBe(false);
    expect(rows.size).toBe(1);
    expect([...rows.values()][0]?.receivedAt).toEqual(event.receivedAt);
  });
  it('retains distinct events and distinct executions', async () => {
    const { repository, rows } = setup();
    await repository.append({ ...event, eventId: 'a' }, snapshot);
    await repository.append({ ...event, eventId: 'b' }, snapshot);
    await repository.append({ ...event, executionId: 'other', eventId: 'a' }, { ...snapshot, executionId: 'other' });
    expect(rows.size).toBe(3);
  });
  it('retains legacy-contract events when timestamp or detail differ', async () => {
    const { repository, rows } = setup();
    await repository.append(event, snapshot);
    await repository.append({ ...event, timestamp: new Date(event.timestamp.getTime() + 1) }, snapshot);
    await repository.append({ ...event, details: { different: true } }, snapshot);
    expect(rows.size).toBe(3);
  });
  it('handles concurrent duplicate creates without modifying evidence', async () => {
    const { repository, rows } = setup();
    await Promise.all([repository.append(event, snapshot), repository.append(event, snapshot)]);
    expect(rows.size).toBe(1);
  });
  it('rejects reuse of producer eventId with changed content', async () => {
    const { repository, rows } = setup();
    await repository.append({ ...event, eventId: 'a' }, snapshot);
    await expect(repository.append({ ...event, eventId: 'a', details: {} }, snapshot)).rejects.toBeInstanceOf(AuditEvidenceConflictError);
    expect(rows.size).toBe(1);
  });
  it('reports an existing event missing its evidence', async () => {
    const { repository, rows, findUnique } = setup();
    await repository.append(event, snapshot);
    findUnique.mockResolvedValueOnce({ ...[...rows.values()][0]!, evidence: undefined } as never);
    await expect(repository.append(event, snapshot)).rejects.toBeInstanceOf(AuditEvidenceConsistencyError);
  });
  it('propagates storage errors and unrelated unique conflicts', async () => {
    const { repository, create } = setup();
    for (const error of [new Error('database unavailable'), { code: 'P2002' }]) {
      create.mockRejectedValueOnce(error);
      await expect(repository.append(event, snapshot)).rejects.toBe(error);
    }
  });
  it('looks up exact execution and preserves missing results', async () => {
    const findUnique = jest.fn().mockResolvedValue(null);
    const repository = new PrismaExecutionRepository({ testExecution: { findUnique } } as unknown as PrismaService);
    await expect(repository.findById(event.executionId)).resolves.toBeNull();
    expect(findUnique).toHaveBeenCalledWith({ where: { executionId: event.executionId } });
  });
});
