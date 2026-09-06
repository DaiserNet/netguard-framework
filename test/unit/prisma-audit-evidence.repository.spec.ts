import { PrismaAuditEvidenceRepository } from '../../src/modules/audits/infrastructure/persistence/prisma-audit-evidence.repository';
import type { PrismaService } from '../../src/shared/infrastructure/persistence/prisma.service';
import { AuditEvidenceConsistencyError } from '../../src/modules/audits/domain/audit-evidence';
import { event, execution, testCase, snapshot } from './fixtures/audit-evidence.fixture';

describe('PrismaAuditEvidenceRepository', () => {
  it('queries one audit and combines snapshot with its original JSONB event', async () => {
    const findMany = jest.fn().mockResolvedValue([{ ...testCase, executions: [{ ...execution,
      telemetryEvents: [{ ...event, id: 'telemetry', eventId: null, evidence: { ...snapshot, telemetryId: 'telemetry' } }],
    }] }]);
    const repository = new PrismaAuditEvidenceRepository({ testCase: { findMany } } as unknown as PrismaService);
    const result = await repository.findByAuditId(testCase.auditId);
    expect(findMany).toHaveBeenCalledWith({ where: { auditId: testCase.auditId },
      include: { executions: { include: { telemetryEvents: { include: { evidence: true } } } } } });
    expect(result?.testCases[0]?.executions[0]?.evidence[0]).toEqual({ ...snapshot, telemetryId: 'telemetry',
      eventId: null, observedResult: event.observedResult, timestamp: event.timestamp, receivedAt: event.receivedAt, details: event.details });
  });
  it.each([null, { ...snapshot, auditId: 'wrong' }, { ...snapshot, executionId: 'wrong' }, { ...snapshot, targetId: 'wrong' }])('rejects incomplete or inconsistent persisted evidence', async evidence => {
    const findMany = jest.fn().mockResolvedValue([{ ...testCase, executions: [{ ...execution, telemetryEvents: [{ ...event, evidence }] }] }]);
    const repository = new PrismaAuditEvidenceRepository({ testCase: { findMany } } as unknown as PrismaService);
    await expect(repository.findByAuditId(testCase.auditId)).rejects.toBeInstanceOf(AuditEvidenceConsistencyError);
  });
  it('preserves not-found and repository failure', async () => {
    const error = new Error('database unavailable');
    const findMany = jest.fn().mockResolvedValueOnce([]).mockRejectedValueOnce(error);
    const repository = new PrismaAuditEvidenceRepository({ testCase: { findMany } } as unknown as PrismaService);
    await expect(repository.findByAuditId('missing')).resolves.toBeNull();
    await expect(repository.findByAuditId('missing')).rejects.toBe(error);
  });
});
