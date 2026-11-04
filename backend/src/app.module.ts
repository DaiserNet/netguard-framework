import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ScheduleModule } from '@nestjs/schedule';
import { validateEnvironment } from './config/environment';
import { PrismaModule } from './shared/infrastructure/persistence/prisma.module';
import { MqttModule } from './shared/infrastructure/mqtt/mqtt.module';
import { HealthModule } from './modules/health/health.module';
import { NodesModule } from './modules/nodes/nodes.module';
import { AuthModule } from './modules/auth/auth.module';
import { TopologyModule } from './modules/topology/topology.module';
import { TestCasesModule } from './modules/test-cases/test-cases.module';
import { EvidenceModule } from './modules/audits/evidence/evidence.module';
import { EventsModule } from './modules/events/events.module';
import { AuditsModule } from './modules/audits/audits.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      cache: true,
      envFilePath: ['.env', 'backend/.env'],
      validate: validateEnvironment,
    }),
    ScheduleModule.forRoot(),
    PrismaModule,
    MqttModule,
    EventsModule,
    HealthModule,
    NodesModule,
    AuthModule,
    TopologyModule,
    TestCasesModule,
    EvidenceModule,
    AuditsModule,
  ],
})
export class AppModule {}
