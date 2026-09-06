import { Module } from '@nestjs/common';
import { PrismaModule } from '../../shared/infrastructure/persistence/prisma.module';
import { NodesModule } from '../nodes/nodes.module';
import { AUDIT_LOOKUP_PORT, type AuditLookupPort } from './application/ports/audit-lookup.port';
import { NODE_LOOKUP_PORT, type NodeLookupPort } from './application/ports/node-lookup.port';
import { TARGET_LOOKUP_PORT, type TargetLookupPort } from './application/ports/target-lookup.port';
import { TEST_CASE_REPOSITORY, type TestCaseRepository } from './application/ports/test-case.repository';
import { CreateTestCaseUseCase } from './application/create-test-case.use-case';
import { GetTestCaseUseCase } from './application/get-test-case.use-case';
import { NodeLookupAdapter } from './infrastructure/adapters/node-lookup.adapter';
import { StubAuditLookupAdapter } from './infrastructure/adapters/stub-audit-lookup.adapter';
import { StubTargetLookupAdapter } from './infrastructure/adapters/stub-target-lookup.adapter';
import { TestCasesController } from './infrastructure/http/test-cases.controller';
import { PrismaTestCaseRepository } from './infrastructure/persistence/prisma-test-case.repository';

@Module({
  imports: [PrismaModule, NodesModule],
  controllers: [TestCasesController],
  providers: [
    { provide: TEST_CASE_REPOSITORY, useClass: PrismaTestCaseRepository },
    { provide: NODE_LOOKUP_PORT, useClass: NodeLookupAdapter },
    { provide: TARGET_LOOKUP_PORT, useClass: StubTargetLookupAdapter },
    { provide: AUDIT_LOOKUP_PORT, useClass: StubAuditLookupAdapter },
    {
      provide: CreateTestCaseUseCase,
      useFactory: (
        repo: TestCaseRepository,
        nodeLookup: NodeLookupPort,
        targetLookup: TargetLookupPort,
        auditLookup: AuditLookupPort,
      ) => new CreateTestCaseUseCase(repo, nodeLookup, targetLookup, auditLookup),
      inject: [TEST_CASE_REPOSITORY, NODE_LOOKUP_PORT, TARGET_LOOKUP_PORT, AUDIT_LOOKUP_PORT],
    },
    {
      provide: GetTestCaseUseCase,
      useFactory: (repo: TestCaseRepository) => new GetTestCaseUseCase(repo),
      inject: [TEST_CASE_REPOSITORY],
    },
  ],
  exports: [TEST_CASE_REPOSITORY, CreateTestCaseUseCase, GetTestCaseUseCase],
})
export class TestCasesModule {}
