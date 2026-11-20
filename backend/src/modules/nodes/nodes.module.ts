import { AuthModule } from '../auth/auth.module';
import { Module } from '@nestjs/common';
import { NodesController } from './nodes.controller';
import { NodesScheduler } from './nodes.scheduler';
import { NodesService } from './nodes.service';

@Module({
  imports: [AuthModule],
  controllers: [NodesController],
  providers: [NodesService, NodesScheduler],
  exports: [NodesService, NodesScheduler],
})
export class NodesModule {}
