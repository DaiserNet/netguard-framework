import { ListAuditHistoryUseCase } from '../../src/modules/audits/application/list-audit-history.use-case';
const unusedHistory = () => new ListAuditHistoryUseCase({ list: jest.fn() });
import { InternalServerErrorException, Logger, NotFoundException } from '@nestjs/common';
import { AuditsController } from '../../src/modules/audits/infrastructure/http/audits.controller';
import { GetAuditByIdUseCase } from '../../src/modules/audits/application/get-audit-by-id.use-case';
import { auditFixture } from './fixtures/audit-evidence.fixture';

describe('AuditsController', () => {
  it('maps audit evidence to a UTC response without evaluation or storage internals', async () => {
    const audit = auditFixture();
    const controller = new AuditsController(new GetAuditByIdUseCase({ findByAuditId: jest.fn().mockResolvedValue(audit) }), unusedHistory());
    const response = await controller.findById(audit.auditId);
    const evidence = response.testCases[0]?.executions[0]?.evidence[0];
    expect(evidence).toMatchObject({ expectedResult: 'BLOCKED', observedResult: 'ALLOWED', timestamp: '2026-09-06T12:00:02.000Z', durationMs: 123 });
    expect(evidence).not.toHaveProperty('eventDigest');
    expect(evidence).not.toHaveProperty('verdict');
  });
  it('maps missing audit to 404', async () => {
    const controller = new AuditsController(new GetAuditByIdUseCase({ findByAuditId: jest.fn().mockResolvedValue(null) }), unusedHistory());
    await expect(controller.findById('missing')).rejects.toBeInstanceOf(NotFoundException);
  });
  it('contains errors and logs only a controlled message', async () => {
    const log = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
    const controller = new AuditsController(new GetAuditByIdUseCase({ findByAuditId: jest.fn().mockRejectedValue(new Error('secret payload')) }), unusedHistory());
    await expect(controller.findById('audit')).rejects.toBeInstanceOf(InternalServerErrorException);
    expect(log).toHaveBeenCalledWith('Audit evidence retrieval failed: INTERNAL_ERROR');
  });
});

