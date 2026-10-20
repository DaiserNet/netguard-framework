import { RealtimeModule } from '../../shared/infrastructure/websocket/realtime.module';
import { REALTIME_EVENT_PUBLISHER, type RealtimeEventPublisherPort } from '../../shared/application/ports/realtime-event-publisher.port';
import { EvaluateExecutionUseCase } from '../audits/application/evaluate-execution.use-case';
import { EXECUTION_EVALUATION_REPOSITORY, type ExecutionEvaluationRepository } from '../audits/application/ports/execution-evaluation.repository';
import { PrismaExecutionEvaluationRepository } from '../audits/infrastructure/persistence/prisma-execution-evaluation.repository';
import { AuditsModule } from '../audits/audits.module';
import { StoreAuditEvidenceUseCase } from '../audits/application/store-audit-evidence.use-case';
import { TelemetryMqttConsumer } from './infrastructure/mqtt/telemetry-mqtt.consumer';
import { PrismaTelemetryRepository } from './infrastructure/persistence/prisma-telemetry.repository';
import { TELEMETRY_REPOSITORY, type TelemetryRepository } from './application/ports/telemetry.repository';
import { ReceiveTelemetryUseCase } from './application/receive-telemetry.use-case';
import { MqttModule } from '../../shared/infrastructure/mqtt/mqtt.module';
import { MESSAGE_PUBLISHER, type MessagePublisherPort } from '../../shared/application/ports/message-publisher.port';
import { NODE_REPOSITORY, type NodeRepository } from '../nodes/application/ports/node.repository';
import { CLOCK_PORT, type ClockPort } from '../nodes/application/ports/clock.port';
import { AUDIT_STRATEGIES, AuditStrategyRegistry } from '../audits/application/strategies/audit-strategy.registry';
import type { AuditStrategy } from '../audits/application/strategies/audit.strategy';
import { PersistedCaseCommandStrategy } from '../audits/application/strategies/persisted-case-command.strategy';
import { VALID_TEST_VECTORS } from './domain/enums/test-vector';
import { EXECUTION_REPOSITORY, type ExecutionRepository } from './application/ports/execution.repository';
import { ExecuteTestCaseUseCase } from './application/execute-test-case.use-case';
import { PrismaExecutionRepository } from './infrastructure/persistence/prisma-execution.repository';
import { TestExecutionsController } from './infrastructure/http/test-executions.controller';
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
  imports: [PrismaModule, NodesModule, MqttModule, AuditsModule, RealtimeModule],
  controllers: [TestCasesController, TestExecutionsController],
  providers: [
    TelemetryMqttConsumer,
    { provide: EXECUTION_EVALUATION_REPOSITORY, useClass: PrismaExecutionEvaluationRepository },
    { provide: EvaluateExecutionUseCase, useFactory: (repository: ExecutionEvaluationRepository, clock: ClockPort, realtime: RealtimeEventPublisherPort) =>
      new EvaluateExecutionUseCase(repository, clock, realtime), inject: [EXECUTION_EVALUATION_REPOSITORY, CLOCK_PORT, REALTIME_EVENT_PUBLISHER] },
    { provide: StoreAuditEvidenceUseCase, useFactory: (telemetry: TelemetryRepository, evaluation: EvaluateExecutionUseCase, realtime: RealtimeEventPublisherPort) => new StoreAuditEvidenceUseCase(telemetry, evaluation, realtime),
      inject: [TELEMETRY_REPOSITORY, EvaluateExecutionUseCase, REALTIME_EVENT_PUBLISHER] },
    { provide: TELEMETRY_REPOSITORY, useClass: PrismaTelemetryRepository },
    {
      provide: ReceiveTelemetryUseCase,
      useFactory: (executions: ExecutionRepository, cases: TestCaseRepository, nodes: NodeRepository, evidence: StoreAuditEvidenceUseCase, clock: ClockPort, evaluation: EvaluateExecutionUseCase) =>
        new ReceiveTelemetryUseCase(executions, cases, nodes, evidence, clock, evaluation),
      inject: [EXECUTION_REPOSITORY, TEST_CASE_REPOSITORY, NODE_REPOSITORY, StoreAuditEvidenceUseCase, CLOCK_PORT, EvaluateExecutionUseCase],
    },
    { provide: EXECUTION_REPOSITORY, useClass: PrismaExecutionRepository },
    {
      provide: AUDIT_STRATEGIES,
      useFactory: () => VALID_TEST_VECTORS.map((vector) => new PersistedCaseCommandStrategy(vector)),
    },
    {
      provide: AuditStrategyRegistry,
      useFactory: (strategies: AuditStrategy[]) => new AuditStrategyRegistry(strategies),
      inject: [AUDIT_STRATEGIES],
    },
    {
      provide: ExecuteTestCaseUseCase,
      useFactory: (
        cases: TestCaseRepository, nodes: NodeRepository, executions: ExecutionRepository,
        publisher: MessagePublisherPort, strategies: AuditStrategyRegistry, clock: ClockPort, evaluation: EvaluateExecutionUseCase, realtime: RealtimeEventPublisherPort,
      ) => new ExecuteTestCaseUseCase(cases, nodes, executions, publisher, strategies, clock, evaluation, realtime),
      inject: [TEST_CASE_REPOSITORY, NODE_REPOSITORY, EXECUTION_REPOSITORY, MESSAGE_PUBLISHER, AuditStrategyRegistry, CLOCK_PORT, EvaluateExecutionUseCase, REALTIME_EVENT_PUBLISHER],
    },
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
