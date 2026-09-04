import { Module } from '@nestjs/common';
import { HealthController } from '../../shared/infrastructure/http/health.controller';
import { MqttModule } from '../../shared/infrastructure/mqtt/mqtt.module';
import { MqttService } from '../../shared/infrastructure/mqtt/mqtt.service';
import { PrismaModule } from '../../shared/infrastructure/persistence/prisma.module';
import { CheckHealthUseCase } from './application/check-health.use-case';
import { MQTT_HEALTH, type MqttHealthPort } from './application/ports/mqtt-health.port';
import { POSTGRES_HEALTH, type PostgresHealthPort } from './application/ports/postgres-health.port';
import { PrismaHealthAdapter } from './infrastructure/prisma-health.adapter';

@Module({
  imports: [PrismaModule, MqttModule],
  controllers: [HealthController],
  providers: [
    { provide: POSTGRES_HEALTH, useClass: PrismaHealthAdapter },
    { provide: MQTT_HEALTH, useExisting: MqttService },
    {
      provide: CheckHealthUseCase,
      useFactory: (postgres: PostgresHealthPort, mqtt: MqttHealthPort) => new CheckHealthUseCase(postgres, mqtt),
      inject: [POSTGRES_HEALTH, MQTT_HEALTH],
    },
  ],
})
export class HealthModule {}
