import { Module } from '@nestjs/common';
import { PrismaModule } from '../../../shared/infrastructure/persistence/prisma.module';
import { AuthModule } from '../../auth/auth.module';
import { EvaluationEngineService } from './evaluation-engine.service';
import { EvidenceController } from './evidence.controller';
import { EvidenceService } from './evidence.service';
import { PcapController } from './pcap.controller';
import { PcapService } from './pcap.service';

@Module({
  imports: [PrismaModule, AuthModule],
  controllers: [EvidenceController, PcapController],
  providers: [EvidenceService, EvaluationEngineService, PcapService],
  exports: [EvidenceService, EvaluationEngineService, PcapService],
})
export class EvidenceModule {}
