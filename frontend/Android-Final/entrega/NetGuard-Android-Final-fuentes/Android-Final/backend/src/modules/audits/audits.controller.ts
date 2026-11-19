import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { AuditsService } from './audits.service';
import { AuditQueryDto } from './dto/audit-query.dto';

@Controller('audits')
@UseGuards(JwtAuthGuard)
export class AuditsController {
  constructor(private readonly auditsService: AuditsService) {}

  @Get()
  async getAllAudits(@Query() query: AuditQueryDto) {
    return this.auditsService.findAll(query);
  }

  @Get('history')
  async getAuditHistory(@Query('auditId') auditId?: string) {
    return this.auditsService.getHistory(auditId);
  }

  @Get(':auditId')
  async getAuditDetail(@Param('auditId') auditId: string) {
    return this.auditsService.findByAuditId(auditId);
  }

  @Get(':auditId/report')
  async getAuditReport(@Param('auditId') auditId: string) {
    return this.auditsService.generateReport(auditId);
  }
}
