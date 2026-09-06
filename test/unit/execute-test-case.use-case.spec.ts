import { ExecuteTestCaseUseCase } from '../../src/modules/test-cases/application/execute-test-case.use-case';
import type { TestCaseRepository } from '../../src/modules/test-cases/application/ports/test-case.repository';
import type { ExecutionRepository } from '../../src/modules/test-cases/application/ports/execution.repository';
import type { NodeRepository } from '../../src/modules/nodes/application/ports/node.repository';
import type { MessagePublisherPort } from '../../src/shared/application/ports/message-publisher.port';
import { AuditStrategyRegistry } from '../../src/modules/audits/application/strategies/audit-strategy.registry';
import { PersistedCaseCommandStrategy } from '../../src/modules/audits/application/strategies/persisted-case-command.strategy';
import { TestCase } from '../../src/modules/test-cases/domain/entities/test-case';
import { TestVector } from '../../src/modules/test-cases/domain/enums/test-vector';
import { ExpectedResult } from '../../src/modules/test-cases/domain/enums/expected-result';
import { InvalidVectorError, NodeNotFoundError, TestCaseNotFoundError } from '../../src/modules/test-cases/domain/errors/test-case.errors';
import { ExecutionConflictError, ExecutionDispatchError, type TestExecution } from '../../src/modules/test-cases/domain/test-execution';
import { NodeStatus } from '../../src/modules/nodes/domain/node-status';

describe('ExecuteTestCaseUseCase', () => {
  const now = new Date('2026-09-06T12:00:00Z');
  const testCase = new TestCase({
    id: '47d79b29-e85d-4f7f-a63e-f1b9b1d9df30', auditId: 'AUD-001',
    sourceNodeId: 'ESP32-01', targetId: 'TARGET-01', protocol: 'TCP',
    port: 443, vector: TestVector.CONNECTIVITY, expectedResult: ExpectedResult.BLOCKED,
    createdAt: now,
  });
  const node = {
    nodeId: 'ESP32-01', status: NodeStatus.ACTIVE, firmwareVersion: '1.0',
    ip: '192.0.2.1', logicalSegment: 'lab', registeredAt: now, createdAt: now, updatedAt: now,
  };
  let cases: jest.Mocked<TestCaseRepository>;
  let nodes: jest.Mocked<NodeRepository>;
  let executions: jest.Mocked<ExecutionRepository>;
  let publisher: jest.Mocked<MessagePublisherPort>;
  let strategy: PersistedCaseCommandStrategy;
  let resolve: jest.Mock;
  let useCase: ExecuteTestCaseUseCase;
  let stored: TestExecution;
  let evaluate: jest.Mock;
  let realtime: { publish: jest.Mock };

  beforeEach(() => {
    cases = { create: jest.fn(), findById: jest.fn().mockResolvedValue(testCase), findByAuditId: jest.fn() };
    nodes = { register: jest.fn(), findById: jest.fn().mockResolvedValue(node) };
    executions = {
      findById: jest.fn(),
      reserve: jest.fn().mockImplementation((execution: TestExecution) => {
        stored = execution;
        return Promise.resolve();
      }),
      markSent: jest.fn().mockImplementation(() => Promise.resolve({ ...stored, status: 'SENT', sentAt: now })),
      markError: jest.fn().mockResolvedValue(undefined),
    };
    publisher = { publish: jest.fn().mockResolvedValue(undefined) };
    strategy = new PersistedCaseCommandStrategy(TestVector.CONNECTIVITY);
    resolve = jest.fn().mockReturnValue(strategy);
    evaluate = jest.fn().mockResolvedValue(undefined);
    realtime = { publish: jest.fn().mockResolvedValue(undefined) };
    useCase = new ExecuteTestCaseUseCase(cases, nodes, executions, publisher, { resolve }, { now: () => now }, { execute: evaluate }, realtime);
  });

  it('reserves the node, publishes correlated persisted parameters and records SENT after publication', async () => {
    const prepare = jest.spyOn(strategy, 'prepare');
    const result = await useCase.execute(testCase.id);
    expect(executions.reserve.mock.calls[0]).toEqual([expect.objectContaining({
      status: 'PENDING', sentAt: null, nodeId: node.nodeId, testCaseId: testCase.id,
    })]);
    expect(resolve).toHaveBeenCalledWith(TestVector.CONNECTIVITY);
    expect(prepare).toHaveBeenCalledWith({
      auditId: 'AUD-001', nodeId: node.nodeId, parameters: { protocol: 'TCP', port: 443 },
    });
    expect(publisher.publish.mock.calls[0]).toEqual(['netguard/nodes/ESP32-01/command', JSON.stringify({
      executionId: result.executionId, testCaseId: testCase.id, nodeId: node.nodeId,
      auditId: 'AUD-001', vector: 'CONNECTIVITY', targetId: 'TARGET-01',
      parameters: { protocol: 'TCP', port: 443 },
    })]);
    expect(result).toEqual(expect.objectContaining({ status: 'SENT', sentAt: now }));
    expect(executions.reserve.mock.invocationCallOrder[0]).toBeLessThan(publisher.publish.mock.invocationCallOrder[0]!);
    expect(publisher.publish.mock.invocationCallOrder[0]).toBeLessThan(executions.markSent.mock.invocationCallOrder[0]!);
  });

  it('emits SENT and node EXECUTING after persistence with correlation and UTC time', async () => {
    const result = await useCase.execute(testCase.id);
    expect(realtime.publish).toHaveBeenNthCalledWith(1, expect.objectContaining({
      eventType: 'node.status.changed', payload: { previousStatus: 'ACTIVE', status: 'EXECUTING' } }));
    expect(realtime.publish).toHaveBeenNthCalledWith(2, {
      version: 1, eventType: 'execution.status.changed', occurredAt: now.toISOString(),
      auditId: testCase.auditId, nodeId: node.nodeId, testCaseId: testCase.id, executionId: result.executionId,
      payload: { sourceNodeId: node.nodeId, targetId: testCase.targetId,
        expectedResult: 'BLOCKED', observedResult: null, status: 'SENT' },
    });
    expect(executions.reserve.mock.invocationCallOrder[0]).toBeLessThan(realtime.publish.mock.invocationCallOrder[0]!);
    expect(executions.markSent.mock.invocationCallOrder[0]).toBeLessThan(realtime.publish.mock.invocationCallOrder[1]!);
  });

  it('emits ERROR only after the MQTT failure is persisted', async () => {
    publisher.publish.mockRejectedValue(new Error('secret'));
    await expect(useCase.execute(testCase.id)).rejects.toBeInstanceOf(ExecutionDispatchError);
    expect(realtime.publish).toHaveBeenLastCalledWith(expect.objectContaining({
      eventType: 'execution.status.changed', auditId: testCase.auditId, nodeId: node.nodeId,
      executionId: stored.executionId, occurredAt: now.toISOString(),
      payload: expect.objectContaining({ status: 'ERROR' }) as unknown,
    }));
    expect(executions.markError.mock.invocationCallOrder[0]).toBeLessThan(realtime.publish.mock.invocationCallOrder[1]!);
    expect(JSON.stringify(realtime.publish.mock.calls)).not.toContain('secret');
  });

  it('keeps SENT when realtime rejects and logs only a controlled message', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    realtime.publish.mockRejectedValue(new Error('secret'));
    await expect(useCase.execute(testCase.id)).resolves.toMatchObject({ status: 'SENT' });
    expect(executions.markError.mock.calls).toHaveLength(0);
    expect(warn).toHaveBeenCalledWith('Realtime publication failed: execution.status.changed');
    expect(JSON.stringify(warn.mock.calls)).not.toContain('secret');
  });

  it('never emits SENT when its persistence fails', async () => {
    executions.markSent.mockRejectedValue(new Error('storage'));
    await expect(useCase.execute(testCase.id)).rejects.toThrow('storage');
    expect(realtime.publish).toHaveBeenCalledTimes(1);
    expect(realtime.publish).toHaveBeenCalledWith(expect.objectContaining({ eventType: 'node.status.changed' }));
  });

  it('rejects a missing case without touching nodes or MQTT', async () => {
    cases.findById.mockResolvedValue(null);
    await expect(useCase.execute(testCase.id)).rejects.toBeInstanceOf(TestCaseNotFoundError);
    expect(nodes.findById.mock.calls).toHaveLength(0);
    expect(publisher.publish.mock.calls).toHaveLength(0);
  });

  it('rejects a missing node', async () => {
    nodes.findById.mockResolvedValue(null);
    await expect(useCase.execute(testCase.id)).rejects.toBeInstanceOf(NodeNotFoundError);
    expect(executions.reserve.mock.calls).toHaveLength(0);
    expect(publisher.publish.mock.calls).toHaveLength(0);
  });

  it.each([NodeStatus.INACTIVE, NodeStatus.EXECUTING, NodeStatus.ERROR])('rejects %s nodes', async (status) => {
    nodes.findById.mockResolvedValue({ ...node, status });
    await expect(useCase.execute(testCase.id)).rejects.toBeInstanceOf(ExecutionConflictError);
    expect(executions.reserve.mock.calls).toHaveLength(0);
    expect(publisher.publish.mock.calls).toHaveLength(0);
  });

  it('rejects a node different from the persisted source', async () => {
    await expect(useCase.execute(testCase.id, 'ESP32-02')).rejects.toBeInstanceOf(ExecutionConflictError);
    expect(publisher.publish.mock.calls).toHaveLength(0);
  });

  it('records controlled ERROR on MQTT failure, retaining correlation and reservation', async () => {
    publisher.publish.mockRejectedValue(new Error('sensitive broker details'));
    await expect(useCase.execute(testCase.id)).rejects.toBeInstanceOf(ExecutionDispatchError);
    expect(executions.markError.mock.calls[0]).toEqual([stored.executionId, 'MQTT_DELIVERY_UNCONFIRMED', now]);
    expect(executions.markSent.mock.calls).toHaveLength(0);
  });

  it('rejects a vector absent from the registry without persistence or publication', async () => {
    resolve.mockImplementation(() => { throw new Error('unsupported'); });
    await expect(useCase.execute(testCase.id)).rejects.toBeInstanceOf(InvalidVectorError);
    expect(executions.reserve.mock.calls).toHaveLength(0);
    expect(publisher.publish.mock.calls).toHaveLength(0);
  });

  it('does not publish when a concurrent request has already claimed the node', async () => {
    executions.reserve.mockRejectedValue(new ExecutionConflictError('Node is no longer ACTIVE'));
    await expect(useCase.execute(testCase.id)).rejects.toBeInstanceOf(ExecutionConflictError);
    expect(publisher.publish.mock.calls).toHaveLength(0);
  });

  it('does not publish or mark transport error when the transaction fails', async () => {
    executions.reserve.mockRejectedValue(new Error('database unavailable'));
    await expect(useCase.execute(testCase.id)).rejects.toThrow('database unavailable');
    expect(publisher.publish.mock.calls).toHaveLength(0);
    expect(executions.markError.mock.calls).toHaveLength(0);
  });

  it('evaluates a recorded dispatch error after markError succeeds', async () => {
    publisher.publish.mockRejectedValue(new Error('offline'));
    await expect(useCase.execute(testCase.id)).rejects.toBeInstanceOf(ExecutionDispatchError);
    expect(evaluate).toHaveBeenCalledWith(stored.executionId);
    expect(executions.markError.mock.invocationCallOrder[0]).toBeLessThan(evaluate.mock.invocationCallOrder[0]!);
  });

  it('does not evaluate when recording the technical error fails', async () => {
    publisher.publish.mockRejectedValue(new Error('offline'));
    executions.markError.mockRejectedValue(new Error('storage unavailable'));
    await expect(useCase.execute(testCase.id)).rejects.toThrow('storage unavailable');
    expect(evaluate).not.toHaveBeenCalled();
  });

  it('does not misclassify persistence failure after publication as a transport failure', async () => {
    executions.markSent.mockRejectedValue(new Error('database unavailable'));
    await expect(useCase.execute(testCase.id)).rejects.toThrow('database unavailable');
    expect(publisher.publish.mock.calls).toHaveLength(1);
    expect(executions.markError.mock.calls).toHaveLength(0);
  });

  it.each(Object.values(TestVector))('prepares %s without vector execution logic', (vector) => {
    const registry = new AuditStrategyRegistry([new PersistedCaseCommandStrategy(vector)]);
    expect(registry.resolve(vector).prepare({
      auditId: 'AUD-001', nodeId: node.nodeId, parameters: { protocol: 'TCP', port: null },
    })).toEqual({ auditId: 'AUD-001', nodeId: node.nodeId, vector, parameters: { protocol: 'TCP', port: null } });
  });
});
