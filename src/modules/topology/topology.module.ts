import { Module } from '@nestjs/common';
import { PrismaModule } from '../../shared/infrastructure/persistence/prisma.module';
import { NodesModule } from '../nodes/nodes.module';
import { NODE_ACTIVITY_REPOSITORY, type NodeActivityRepository } from '../nodes/application/ports/node-activity.repository';
import { GetTopologyUseCase } from './application/get-topology.use-case';
import { ConfigureTopologyUseCase } from './application/configure-topology.use-case';
import { SEGMENT_REPOSITORY, type SegmentRepository } from './application/ports/segment.repository';
import { ASSET_REPOSITORY, type AssetRepository } from './application/ports/asset.repository';
import { EDGE_REPOSITORY, type EdgeRepository } from './application/ports/edge.repository';
import { PrismaSegmentRepository } from './infrastructure/persistence/prisma-segment.repository';
import { PrismaAssetRepository } from './infrastructure/persistence/prisma-asset.repository';
import { PrismaEdgeRepository } from './infrastructure/persistence/prisma-edge.repository';
import { TopologyController } from './infrastructure/http/topology.controller';
@Module({
  imports: [PrismaModule, NodesModule],
  controllers: [TopologyController],
  providers: [
    { provide: SEGMENT_REPOSITORY, useClass: PrismaSegmentRepository },
    { provide: ASSET_REPOSITORY, useClass: PrismaAssetRepository },
    { provide: EDGE_REPOSITORY, useClass: PrismaEdgeRepository },
    { provide: GetTopologyUseCase,
      useFactory: (segments: SegmentRepository, assets: AssetRepository, edges: EdgeRepository, nodes: NodeActivityRepository) => new GetTopologyUseCase(segments, assets, edges, nodes),
      inject: [SEGMENT_REPOSITORY, ASSET_REPOSITORY, EDGE_REPOSITORY, NODE_ACTIVITY_REPOSITORY] },
    { provide: ConfigureTopologyUseCase,
      useFactory: (segments: SegmentRepository, assets: AssetRepository, edges: EdgeRepository, nodes: NodeActivityRepository) => new ConfigureTopologyUseCase(segments, assets, edges, nodes),
      inject: [SEGMENT_REPOSITORY, ASSET_REPOSITORY, EDGE_REPOSITORY, NODE_ACTIVITY_REPOSITORY] },
  ],
})
export class TopologyModule {}
