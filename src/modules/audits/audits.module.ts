import { Module } from '@nestjs/common';
import { AUDIT_LOG_REPOSITORY } from './application/ports/audit-log.repository';
import { AUDIT_STRATEGIES, AuditStrategyRegistry } from './application/strategies/audit-strategy.registry';
import type { AuditStrategy } from './application/strategies/audit.strategy';
import { PrismaAuditLogRepository } from './infrastructure/persistence/prisma-audit-log.repository';
import { PrismaModule } from '../../shared/infrastructure/persistence/prisma.module';

@Module({
  imports: [PrismaModule],
  providers: [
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
