import { Module } from '@nestjs/common';
import { HealthController } from './health.controller';
import { HealthService } from './health.service';
import { PrismaModule } from '../../shared/infrastructure/persistence/prisma.module';
import { MqttModule } from '../../shared/infrastructure/mqtt/mqtt.module';

@Module({
  imports: [PrismaModule, MqttModule],
  controllers: [HealthController],
  providers: [HealthService],
  exports: [HealthService],
})
export class HealthModule {}
