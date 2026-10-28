import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { validateEnvironment } from './config/environment';
import { PrismaModule } from './shared/infrastructure/persistence/prisma.module';
import { MqttModule } from './shared/infrastructure/mqtt/mqtt.module';
import { HealthModule } from './modules/health/health.module';

/**
 * Módulo Raíz de la Aplicación (NestJS).
 * En la Fase 2 orquesta ConfigModule, PrismaModule, MqttModule y HealthModule.
 */
@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      cache: true,
      envFilePath: ['.env', 'backend/.env'],
      validate: validateEnvironment,
    }),
    PrismaModule,
    MqttModule,
    HealthModule,
  ],
})
export class AppModule {}
