import { Module } from '@nestjs/common';
import { PrismaModule } from '../../shared/infrastructure/persistence/prisma.module';
import { NODE_REPOSITORY, type NodeRepository } from './application/ports/node.repository';
import { RegisterNodeUseCase } from './application/register-node.use-case';
import { NodesController } from './infrastructure/http/nodes.controller';
import { PrismaNodeRepository } from './infrastructure/persistence/prisma-node.repository';

@Module({
  imports: [PrismaModule],
  controllers: [NodesController],
  providers: [
    { provide: NODE_REPOSITORY, useClass: PrismaNodeRepository },
    {
      provide: RegisterNodeUseCase,
      useFactory: (nodes: NodeRepository) => new RegisterNodeUseCase(nodes),
      inject: [NODE_REPOSITORY],
    },
  ],
  exports: [NODE_REPOSITORY],
})
export class NodesModule {}
