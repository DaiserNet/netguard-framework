import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { validateEnvironment } from './config/environment';
import { PrismaModule } from './shared/infrastructure/persistence/prisma.module';
import { HealthModule } from './modules/health/health.module';

/**
 * Módulo Raíz de la Aplicación (NestJS).
 * En la Fase 1 carga la Configuración Centralizada, el Módulo de Persistencia y el HealthCheck.
 * En fases posteriores alojará AuthModule, NodesModule, MqttModule, TestCasesModule, etc.
 */
@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      cache: true,
      validate: validateEnvironment,
    }),
    PrismaModule,
    HealthModule,
  ],
})
export class AppModule {}
