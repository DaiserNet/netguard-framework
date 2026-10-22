import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../../../generated/prisma/client';
import type { Environment } from '../../../config/environment';

/**
 * Servicio de conexión a PostgreSQL mediante Prisma Client.
 * Administra el ciclo de vida del pool de conexiones para evitar fugas de memoria.
 */
@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PrismaService.name);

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

  async onModuleInit(): Promise<void> {
    this.logger.log('Inicializando cliente Prisma y pool de conexiones PostgreSQL...');
  }

  async onModuleDestroy(): Promise<void> {
    this.logger.log('Cerrando conexiones activas de Prisma con PostgreSQL...');
    await this.$disconnect();
  }
}
