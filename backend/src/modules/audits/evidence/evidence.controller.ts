import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { EvidenceService } from './evidence.service';

@Controller()
@UseGuards(JwtAuthGuard)
export class EvidenceController {
  constructor(private readonly evidenceService: EvidenceService) {}

  @Get('audits/:auditId/evidence')
  async getByAuditId(@Param('auditId') auditId: string) {
    return this.evidenceService.findByAuditId(auditId);
  }

  @Get('evidence/:id')
  async getById(@Param('id') id: string) {
    return this.evidenceService.findById(id);
  }

  @Get('evidence')
  async getAll(@Query('auditId') auditId?: string) {
    return this.evidenceService.findAll(auditId);
  }

  @Get('test-cases/:testCaseId/evidence')
  async getByTestCaseId(@Param('testCaseId') testCaseId: string) {
    return this.evidenceService.findByTestCaseId(testCaseId);
  }
}
