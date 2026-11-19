import { Controller, Get, Param, ParseUUIDPipe, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { AuditsService } from './audits.service';
import { AuditQueryDto } from './dto/audit-query.dto';

@Controller('audits')
@UseGuards(JwtAuthGuard)
export class AuditsController {
  constructor(private readonly auditsService: AuditsService) {}

  @Get()
  async getAllAudits(@Query() query: AuditQueryDto) {
    return await this.auditsService.findAll(query);
  }

  @Get('history')
  async getAuditHistory(@Query() query: AuditQueryDto) {
    return await this.auditsService.getHistory(query);
  }

  @Get('executions/:executionId')
  async getExecutionDetail(@Param('executionId', ParseUUIDPipe) executionId: string) {
    return await this.auditsService.findExecutionById(executionId);
  }

  @Get(':auditId')
  async getAuditDetail(@Param('auditId') auditId: string) {
    return await this.auditsService.findByAuditId(auditId);
  }

  @Get(':auditId/report')
  async getAuditReport(@Param('auditId') auditId: string) {
    return await this.auditsService.generateReport(auditId);
  }
}
