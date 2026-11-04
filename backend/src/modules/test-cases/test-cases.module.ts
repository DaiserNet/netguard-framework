import { Module } from '@nestjs/common';
import { PrismaModule } from '../../shared/infrastructure/persistence/prisma.module';
import { TopologyModule } from '../topology/topology.module';
import { NodesModule } from '../nodes/nodes.module';
import { AuthModule } from '../auth/auth.module';
import { TestCasesController } from './test-cases.controller';
import { TestCasesService } from './test-cases.service';

@Module({
  imports: [PrismaModule, TopologyModule, NodesModule, AuthModule],
  controllers: [TestCasesController],
  providers: [TestCasesService],
  exports: [TestCasesService],
})
export class TestCasesModule {}
