import { TopologyModule } from './modules/topology/topology.module';
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { validateEnvironment } from './config/environment';
import { HealthModule } from './modules/health/health.module';
import { NodesModule } from './modules/nodes/nodes.module';
import { TestCasesModule } from './modules/test-cases/test-cases.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, cache: true, validate: validateEnvironment }),
    HealthModule,
    TopologyModule,
    NodesModule,
    TestCasesModule,
  ],
})
export class AppModule {}
