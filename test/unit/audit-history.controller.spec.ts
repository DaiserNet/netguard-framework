import { BadRequestException, InternalServerErrorException, Logger, ValidationPipe } from '@nestjs/common';
import { AuditsController } from '../../src/modules/audits/infrastructure/http/audits.controller';
import { GetAuditByIdUseCase } from '../../src/modules/audits/application/get-audit-by-id.use-case';
import { ListAuditHistoryUseCase } from '../../src/modules/audits/application/list-audit-history.use-case';
import { AuditHistoryQueryDto } from '../../src/modules/audits/infrastructure/http/dto/audit-history-query.dto';
import { auditFixture } from './fixtures/audit-evidence.fixture';

describe('HU-016 HTTP', () => {
  const list = jest.fn();
  const controller = new AuditsController(new GetAuditByIdUseCase({ findByAuditId: jest.fn() }), new ListAuditHistoryUseCase({ list }));
  beforeEach(() => list.mockReset());

  it('serializes UTC dates and retains pagination and stored counts', async () => {
    list.mockResolvedValue({ items: [{ auditId: 'a', createdAt: new Date('2026-09-06T00:00:00Z'), nodeIds: ['n'],
      testCaseCount: 1, executionCount: 2, results: { PASS: 1, FAIL: 0, ERROR: 0 } }], total: 3, page: 2, pageSize: 1 });
    expect(await controller.list({ page: '2', pageSize: '1' })).toEqual({ items: [{ auditId: 'a', createdAt: '2026-09-06T00:00:00.000Z',
      nodeIds: ['n'], testCaseCount: 1, executionCount: 2, results: { PASS: 1, FAIL: 0, ERROR: 0 } }], total: 3, page: 2, pageSize: 1 });
  });

  it.each([{ from: 'bad' }, { from: '2026-09-07T00:00:00Z', to: '2026-09-06T00:00:00Z' },
    { evaluation: 'UNKNOWN' }, { page: '0' }, { pageSize: '101' }, { page: ['1', '2'] }])('maps invalid %j to 400', async input => {
    await expect(controller.list(input)).rejects.toBeInstanceOf(BadRequestException);
    expect(list).not.toHaveBeenCalled();
  });

  it('works with the existing whitelist pipe and rejects unsupported query parameters', async () => {
    list.mockResolvedValue({ items: [], total: 0, page: 2, pageSize: 20 });
    const pipe = new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true });
    const metadata = { type: 'query' as const, metatype: AuditHistoryQueryDto };
    const query: AuditHistoryQueryDto = await pipe.transform({ evaluation: 'PASS', page: '2' }, metadata) as AuditHistoryQueryDto;
    await controller.list(query);
    expect(list).toHaveBeenCalledWith(expect.objectContaining({ evaluation: 'PASS', page: 2 }));
    await expect(pipe.transform({ sort: 'arbitrary' }, metadata)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('contains database failures without exposing private details', async () => {
    const log = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
    list.mockRejectedValue(new Error('secret connection details'));
    await expect(controller.list({})).rejects.toBeInstanceOf(InternalServerErrorException);
    expect(log).toHaveBeenCalledWith('Audit history retrieval failed: INTERNAL_ERROR');
  });

  it('reuses HU-013 and selects the persisted evaluation evidence, not the newest observation', async () => {
    const audit = auditFixture();
    const execution = audit.testCases[0]!.executions[0]!;
    const selected = execution.evidence[0]!;
    audit.testCases[0]!.executions[0] = { ...execution, evaluation: 'FAIL', evaluatedAt: new Date('2026-09-06T12:00:04Z'),
      evaluationTelemetryId: selected.telemetryId, evidence: [
        { ...selected, telemetryId: 'newer', timestamp: new Date('2026-09-07T00:00:00Z'), durationMs: 999 }, selected,
      ] };
    const snapshot = JSON.stringify(audit);
    const detail = new AuditsController(new GetAuditByIdUseCase({ findByAuditId: jest.fn().mockResolvedValue(audit) }), new ListAuditHistoryUseCase({ list }));
    const result = (await detail.findById(audit.auditId)).testCases[0]!.executions[0]!;
    expect(result).toMatchObject({ executionId: execution.executionId, testCaseId: execution.testCaseId, nodeId: execution.nodeId,
      sourceNodeId: selected.sourceNodeId, targetId: selected.targetId, expectedResult: selected.expectedResult,
      observedResult: selected.observedResult, durationMs: 123, evaluation: 'FAIL', evaluationTelemetryId: selected.telemetryId,
      evaluatedAt: '2026-09-06T12:00:04.000Z', updatedAt: execution.updatedAt.toISOString(),
    });
    expect(result.evidence.map(e => e.telemetryId)).toEqual([selected.telemetryId, 'newer']);
    expect(JSON.stringify(audit)).toBe(snapshot);
    expect(list).not.toHaveBeenCalled();
  });

  it('keeps ERROR or pending executions without observation explicit and does not infer duration', async () => {
    const audit = auditFixture();
    audit.testCases[0]!.executions[0] = { ...audit.testCases[0]!.executions[0]!, evaluation: 'ERROR', evidence: [] };
    const detail = new AuditsController(new GetAuditByIdUseCase({ findByAuditId: jest.fn().mockResolvedValue(audit) }), new ListAuditHistoryUseCase({ list }));
    expect((await detail.findById(audit.auditId)).testCases[0]!.executions[0]).toMatchObject({
      evaluation: 'ERROR', observedResult: null, durationMs: null, evidence: [], evaluationTelemetryId: null,
    });
  });
});
