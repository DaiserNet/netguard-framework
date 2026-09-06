import { GetAuditByIdUseCase } from '../../src/modules/audits/application/get-audit-by-id.use-case';
import { AuditNotFoundError } from '../../src/modules/test-cases/domain/errors/test-case.errors';
import { AuditEvidenceConsistencyError } from '../../src/modules/audits/domain/audit-evidence';
import { auditFixture } from './fixtures/audit-evidence.fixture';

describe('GetAuditByIdUseCase', () => {
  it('returns only the requested audit with cases, executions and evidence', async () => {
    const audit = auditFixture();
    const findByAuditId = jest.fn().mockResolvedValue(audit);
    await expect(new GetAuditByIdUseCase({ findByAuditId }).execute(audit.auditId)).resolves.toEqual(audit);
    expect(findByAuditId).toHaveBeenCalledWith(audit.auditId);
  });
  it('orders cases, executions and events chronologically without mutating repository data', async () => {
    const audit = auditFixture();
    const testCase = audit.testCases[0]!;
    const execution = testCase.executions[0]!;
    const evidence = execution.evidence[0]!;
    execution.evidence = [{ ...evidence, telemetryId: 'later', timestamp: new Date('2027-01-01Z') }, evidence];
    testCase.executions = [{ ...execution, executionId: 'later', createdAt: new Date('2027-01-01Z'), evidence: [] }, execution];
    audit.testCases.unshift({ ...testCase, id: 'later', createdAt: new Date('2027-01-01Z'), executions: [] });
    const result = await new GetAuditByIdUseCase({ findByAuditId: jest.fn().mockResolvedValue(audit) }).execute(audit.auditId);
    expect(result.testCases.map(c => c.id)).toEqual([testCase.id, 'later']);
    expect(result.testCases[0]?.executions.map(e => e.executionId)).toEqual([execution.executionId, 'later']);
    expect(result.testCases[0]?.executions[0]?.evidence.map(e => e.telemetryId)).toEqual([evidence.telemetryId, 'later']);
    expect(audit.testCases[0]?.id).toBe('later');
  });
  it('returns cases with no executions or observations', async () => {
    const audit = auditFixture();
    audit.testCases[0]!.executions = [];
    await expect(new GetAuditByIdUseCase({ findByAuditId: jest.fn().mockResolvedValue(audit) }).execute(audit.auditId)).resolves.toEqual(audit);
  });
  it('rejects unknown audit', async () => {
    await expect(new GetAuditByIdUseCase({ findByAuditId: jest.fn().mockResolvedValue(null) }).execute('missing')).rejects.toBeInstanceOf(AuditNotFoundError);
  });
  it('rejects cross-audit evidence', async () => {
    const audit = auditFixture();
    const execution = audit.testCases[0]!.executions[0]!;
    execution.evidence = [{ ...execution.evidence[0]!, auditId: 'different' }];
    await expect(new GetAuditByIdUseCase({ findByAuditId: jest.fn().mockResolvedValue(audit) }).execute(audit.auditId)).rejects.toBeInstanceOf(AuditEvidenceConsistencyError);
  });
  it('propagates repository failure', async () => {
    const error = new Error('private database information');
    await expect(new GetAuditByIdUseCase({ findByAuditId: jest.fn().mockRejectedValue(error) }).execute('audit')).rejects.toBe(error);
  });
});
