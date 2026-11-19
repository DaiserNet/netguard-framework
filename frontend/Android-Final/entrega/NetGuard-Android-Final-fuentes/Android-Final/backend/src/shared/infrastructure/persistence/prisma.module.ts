import { Global, Module } from '@nestjs/common';
import { PrismaService } from './prisma.service';

/**
 * Módulo global de persistencia.
 * Al estar marcado con @Global(), permite inyectar PrismaService en cualquier módulo del sistema
 * sin necesidad de reimportar PrismaModule repetidamente.
 */
@Global()
@Module({
  providers: [PrismaService],
  exports: [PrismaService],
})
export class PrismaModule {}
