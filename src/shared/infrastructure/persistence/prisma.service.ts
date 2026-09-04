import { Injectable, type OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../../../generated/prisma/client';
import type { Environment } from '../../../config/environment';

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleDestroy {
  constructor(config: ConfigService<Environment, true>) {
    super({
      adapter: new PrismaPg({
        connectionString: config.get('DATABASE_URL', { infer: true }),
        connectionTimeoutMillis: config.get('DATABASE_TIMEOUT_MS', { infer: true }),
        query_timeout: config.get('DATABASE_TIMEOUT_MS', { infer: true }),
        statement_timeout: config.get('DATABASE_TIMEOUT_MS', { infer: true }),
        max: 10,
      }),
    });
  }

  // Lazy connection: liveness can start before infrastructure; queries still fail if DB is unavailable.
  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
