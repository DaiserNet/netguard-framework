import { Module } from '@nestjs/common';
import { PrismaModule } from '../../../shared/infrastructure/persistence/prisma.module';
import { AuthModule } from '../../auth/auth.module';
import { EvidenceController } from './evidence.controller';
import { EvidenceService } from './evidence.service';
import { EvaluationEngineService } from './evaluation-engine.service';

@Module({
  imports: [PrismaModule, AuthModule],
  controllers: [EvidenceController],
  providers: [EvidenceService, EvaluationEngineService],
  exports: [EvidenceService, EvaluationEngineService],
})
export class EvidenceModule {}
