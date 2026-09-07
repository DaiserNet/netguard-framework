import { ListAuditHistoryUseCase } from './application/list-audit-history.use-case';
import { AUDIT_HISTORY_REPOSITORY, type AuditHistoryRepository } from './application/ports/audit-history.repository';
import { PrismaAuditHistoryRepository } from './infrastructure/persistence/prisma-audit-history.repository';
import { GetAuditByIdUseCase } from './application/get-audit-by-id.use-case';
import { AUDIT_EVIDENCE_REPOSITORY, type AuditEvidenceRepository } from './application/ports/audit-evidence.repository';
import { PrismaAuditEvidenceRepository } from './infrastructure/persistence/prisma-audit-evidence.repository';
import { AuditsController } from './infrastructure/http/audits.controller';
import { Module } from '@nestjs/common';
import { AUDIT_LOG_REPOSITORY } from './application/ports/audit-log.repository';
import { AUDIT_STRATEGIES, AuditStrategyRegistry } from './application/strategies/audit-strategy.registry';
import type { AuditStrategy } from './application/strategies/audit.strategy';
import { PrismaAuditLogRepository } from './infrastructure/persistence/prisma-audit-log.repository';
import { PrismaModule } from '../../shared/infrastructure/persistence/prisma.module';

@Module({
  imports: [PrismaModule],
  controllers: [AuditsController],
  providers: [
    { provide: AUDIT_HISTORY_REPOSITORY, useClass: PrismaAuditHistoryRepository },
    { provide: ListAuditHistoryUseCase, useFactory: (repository: AuditHistoryRepository) => new ListAuditHistoryUseCase(repository),
      inject: [AUDIT_HISTORY_REPOSITORY] },
    { provide: AUDIT_EVIDENCE_REPOSITORY, useClass: PrismaAuditEvidenceRepository },
    { provide: GetAuditByIdUseCase, useFactory: (repository: AuditEvidenceRepository) => new GetAuditByIdUseCase(repository),
      inject: [AUDIT_EVIDENCE_REPOSITORY] },
    { provide: AUDIT_STRATEGIES, useValue: [] satisfies AuditStrategy[] },
    {
      provide: AuditStrategyRegistry,
      useFactory: (strategies: AuditStrategy[]) => new AuditStrategyRegistry(strategies),
      inject: [AUDIT_STRATEGIES],
    },
    { provide: AUDIT_LOG_REPOSITORY, useClass: PrismaAuditLogRepository },
  ],
  exports: [AuditStrategyRegistry, AUDIT_LOG_REPOSITORY],
})
export class AuditsModule {}
