import { Inject, Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../../shared/infrastructure/persistence/prisma.service';
import type { PostgresHealthPort, PostgresStatus } from '../application/ports/postgres-health.port';

@Injectable()
export class PrismaHealthAdapter implements PostgresHealthPort {
  private readonly logger = new Logger(PrismaHealthAdapter.name);

  constructor(@Inject(PrismaService) private readonly prisma: Pick<PrismaService, '$queryRaw'>) {}

  async check(): Promise<PostgresStatus> {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      return 'up';
    } catch {
      this.logger.warn('PostgreSQL health check failed; check database availability and configuration');
      return 'down';
    }
  }
}
