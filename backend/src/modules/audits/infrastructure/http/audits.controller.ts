import { ListAuditHistoryUseCase } from '../../application/list-audit-history.use-case';
import { InvalidAuditHistoryQueryError } from '../../application/queries/audit-history.query';
import { AuditHistoryQueryDto } from './dto/audit-history-query.dto';
import { toAuditHistoryResponse, type AuditHistoryResponse } from './dto/audit-history.response';
import { BadRequestException, Query, Controller, Get, Header, InternalServerErrorException, Logger, NotFoundException, Param } from '@nestjs/common';
import { GetAuditByIdUseCase } from '../../application/get-audit-by-id.use-case';
import { AuditNotFoundError } from '../../../test-cases/domain/errors/test-case.errors';
import { toAuditResponse, type AuditResponse } from './dto/audit.response';

@Controller('audits')
export class AuditsController {
  private readonly logger = new Logger(AuditsController.name);
  constructor(private readonly getAudit: GetAuditByIdUseCase, private readonly listHistory: ListAuditHistoryUseCase) {}
  @Get()
  @Header('Cache-Control', 'no-store')
  async list(@Query() query: AuditHistoryQueryDto): Promise<AuditHistoryResponse> {
    try { return toAuditHistoryResponse(await this.listHistory.execute(query)); }
    catch (error: unknown) {
      if (error instanceof InvalidAuditHistoryQueryError) throw new BadRequestException(error.message);
      this.logger.error('Audit history retrieval failed: INTERNAL_ERROR');
      throw new InternalServerErrorException();
    }
  }
  @Get(':auditId')
  @Header('Cache-Control', 'no-store')
  async findById(@Param('auditId') auditId: string): Promise<AuditResponse> {
    try { return toAuditResponse(await this.getAudit.execute(auditId)); }
    catch (error: unknown) {
      if (error instanceof AuditNotFoundError) throw new NotFoundException('Audit not found');
      this.logger.error('Audit evidence retrieval failed: INTERNAL_ERROR');
      throw new InternalServerErrorException();
    }
  }
}

