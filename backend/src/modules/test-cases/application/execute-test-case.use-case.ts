import { publishRealtime, type RealtimeEventPublisherPort } from '../../../shared/application/ports/realtime-event-publisher.port';
import type { EvaluateExecutionPort } from '../../audits/application/evaluate-execution.use-case';
import { randomUUID } from 'node:crypto';
import type { MessagePublisherPort } from '../../../shared/application/ports/message-publisher.port';
import type { AuditStrategyRegistry } from '../../audits/application/strategies/audit-strategy.registry';
import type { NodeRepository } from '../../nodes/application/ports/node.repository';
import type { ClockPort } from '../../nodes/application/ports/clock.port';
import { NodeStatus } from '../../nodes/domain/node-status';
import { NODE_ID_MAX_LENGTH, NODE_ID_PATTERN } from '../../nodes/domain/node-registration';
import { InvalidTestCaseError, InvalidVectorError, NodeNotFoundError, TestCaseNotFoundError } from '../domain/errors/test-case.errors';
import { VALID_TEST_VECTORS } from '../domain/enums/test-vector';
import { ExecutionConflictError, ExecutionDispatchError, ExecutionStatus, type TestExecution } from '../domain/test-execution';
import type { TestCaseRepository } from './ports/test-case.repository';
import type { ExecutionRepository } from './ports/execution.repository';

export class ExecuteTestCaseUseCase {
  constructor(
    private readonly cases: TestCaseRepository,
    private readonly nodes: NodeRepository,
    private readonly executions: ExecutionRepository,
    private readonly publisher: MessagePublisherPort,
    private readonly strategies: Pick<AuditStrategyRegistry, 'resolve'>,
    private readonly clock: ClockPort,
    private readonly evaluation: EvaluateExecutionPort,
    private readonly realtime?: RealtimeEventPublisherPort,
  ) {}

  async execute(testCaseId: string, selectedNodeId?: string): Promise<TestExecution> {
    const testCase = await this.cases.findById(testCaseId);
    if (!testCase) throw new TestCaseNotFoundError(testCaseId);
    const nodeId = selectedNodeId ?? testCase.sourceNodeId;
    if (typeof nodeId !== 'string' || nodeId.length > NODE_ID_MAX_LENGTH || !NODE_ID_PATTERN.test(nodeId)) {
      throw new InvalidTestCaseError('Invalid nodeId');
    }
    const node = await this.nodes.findById(nodeId);
    if (!node) throw new NodeNotFoundError(nodeId);
    if (node.status !== NodeStatus.ACTIVE) {
      throw new ExecutionConflictError('Only ACTIVE nodes can start an execution');
    }
    if (nodeId !== testCase.sourceNodeId) {
      throw new ExecutionConflictError('Selected node does not match the test case source node');
    }
    if (!VALID_TEST_VECTORS.includes(testCase.vector)) {
      throw new InvalidVectorError('Unsupported audit vector');
    }
    let strategy;
    try {
      strategy = this.strategies.resolve(testCase.vector);
    } catch {
      throw new InvalidVectorError('Unsupported audit vector');
    }
    const prepared = strategy.prepare({
      auditId: testCase.auditId,
      nodeId,
      parameters: { protocol: testCase.protocol, port: testCase.port },
    });
    const now = this.clock.now();
    const execution: TestExecution = {
      executionId: randomUUID(), testCaseId: testCase.id, nodeId,
      status: ExecutionStatus.PENDING, createdAt: now, updatedAt: now,
      sentAt: null, errorCode: null,
    };
    const command = {
      executionId: execution.executionId,
      testCaseId: testCase.id,
      nodeId,
      auditId: testCase.auditId,
      vector: testCase.vector,
      targetId: testCase.targetId,
      parameters: prepared.parameters,
    };
    // Serialize before reserving so a preparation failure cannot strand a node.
    const payload = JSON.stringify(command);
    await this.executions.reserve(execution);
    const correlation = { auditId: testCase.auditId, executionId: execution.executionId, testCaseId: testCase.id, nodeId };
    const resultPayload = { sourceNodeId: testCase.sourceNodeId, targetId: testCase.targetId,
      expectedResult: testCase.expectedResult, observedResult: null };
    await publishRealtime(this.realtime, { ...correlation, version: 1, eventType: 'node.status.changed',
      occurredAt: now.toISOString(), payload: { previousStatus: NodeStatus.ACTIVE, status: NodeStatus.EXECUTING } });
    try {
      await this.publisher.publish('netguard/nodes/' + nodeId + '/command', payload);
    } catch {
      const failedAt = this.clock.now();
      await this.executions.markError(execution.executionId, 'MQTT_DELIVERY_UNCONFIRMED', failedAt);
      await publishRealtime(this.realtime, { ...correlation, version: 1, eventType: 'execution.status.changed',
        occurredAt: failedAt.toISOString(), payload: { ...resultPayload, status: ExecutionStatus.ERROR } });
      await this.evaluation.execute(execution.executionId);
      throw new ExecutionDispatchError(execution.executionId);
    }
    // A database failure after broker acknowledgement is not an MQTT failure.
    // Keep the node reserved; never automatically republish an ambiguous delivery.
    const sent = await this.executions.markSent(execution.executionId, this.clock.now());
    await publishRealtime(this.realtime, { ...correlation, version: 1, eventType: 'execution.status.changed',
      occurredAt: sent.updatedAt.toISOString(), payload: { ...resultPayload, status: sent.status } });
    return sent;
  }
}
