
import { ReceiveTelemetryUseCase } from '../../src/modules/test-cases/application/receive-telemetry.use-case';
import { validateTelemetry } from '../../src/modules/test-cases/application/contracts/telemetry.contract';
import type { ExecutionRepository } from '../../src/modules/test-cases/application/ports/execution.repository';
import type { TestCaseRepository } from '../../src/modules/test-cases/application/ports/test-case.repository';
import type { NodeRepository } from '../../src/modules/nodes/application/ports/node.repository';
import type { StoreAuditEvidencePort } from '../../src/modules/audits/application/ports/store-audit-evidence.port';
import { InvalidTelemetryError } from '../../src/modules/test-cases/domain/telemetry-event';
import { ExecutionStatus } from '../../src/modules/test-cases/domain/test-execution';
import { TestVector } from '../../src/modules/test-cases/domain/enums/test-vector';
import { ExpectedResult } from '../../src/modules/test-cases/domain/enums/expected-result';
import { TestCase } from '../../src/modules/test-cases/domain/entities/test-case';
import { NodeStatus } from '../../src/modules/nodes/domain/node-status';

export const telemetryPayload = {
  executionId: '47d79b29-e85d-4f7f-a63e-f1b9b1d9df30',
  testCaseId: '57d79b29-e85d-4f7f-a63e-f1b9b1d9df30',
  auditId: 'AUD-001', nodeId: 'ESP32-01', sourceNodeId: 'ESP32-01', targetId: 'TARGET-01',
  vector: TestVector.CONNECTIVITY, timestamp: '2026-09-06T12:00:00Z',
  observedResult: ExpectedResult.ALLOWED, details: { protocol: 'TCP', port: 443, response: { latencyMs: 8 } },
};

describe('ReceiveTelemetryUseCase', () => {
  const now = new Date('2026-09-06T12:00:01Z');
  const execution = {
    executionId: telemetryPayload.executionId, testCaseId: telemetryPayload.testCaseId,
    nodeId: telemetryPayload.nodeId, status: ExecutionStatus.SENT,
    createdAt: now, updatedAt: now, sentAt: now, errorCode: null,
  };
  const testCase = new TestCase({
    id: telemetryPayload.testCaseId, auditId: 'AUD-001', sourceNodeId: 'ESP32-01', targetId: 'TARGET-01',
    vector: TestVector.CONNECTIVITY, expectedResult: ExpectedResult.BLOCKED, protocol: 'TCP', port: 443, createdAt: now,
  });
  let executions: jest.Mocked<ExecutionRepository>;
  let cases: jest.Mocked<TestCaseRepository>;
  let nodes: jest.Mocked<NodeRepository>;
  let telemetry: jest.Mocked<StoreAuditEvidencePort>;
  let useCase: ReceiveTelemetryUseCase;
  let evaluate: jest.Mock;
  beforeEach(() => {
    executions = { findById: jest.fn().mockResolvedValue(execution), reserve: jest.fn(), markSent: jest.fn(), markError: jest.fn() };
    cases = { findById: jest.fn().mockResolvedValue(testCase), create: jest.fn(), findByAuditId: jest.fn() };
    nodes = { register: jest.fn(), findById: jest.fn().mockResolvedValue({
      nodeId: 'ESP32-01', firmwareVersion: '1.0', ip: '192.0.2.1', logicalSegment: 'lab',
      status: NodeStatus.EXECUTING, registeredAt: now, createdAt: now, updatedAt: now,
    }) };
    telemetry = { execute: jest.fn().mockResolvedValue(undefined) };
    evaluate = jest.fn().mockResolvedValue(undefined);
    useCase = new ReceiveTelemetryUseCase(executions, cases, nodes, telemetry, { now: () => now }, { execute: evaluate });
  });

  it('correlates by explicit execution and stores observation without evaluating expected result or updating state', async () => {
    await useCase.execute({ ...telemetryPayload, pass: true });
    expect(executions.findById.mock.calls).toEqual([[telemetryPayload.executionId]]);
    expect(cases.findById.mock.calls).toEqual([[execution.testCaseId]]);
    expect(nodes.findById.mock.calls).toEqual([[execution.nodeId]]);
    expect(telemetry.execute.mock.calls).toEqual([[{ execution, testCase, event: {
      executionId: execution.executionId, auditId: 'AUD-001', sourceNodeId: 'ESP32-01', targetId: 'TARGET-01',
      vector: TestVector.CONNECTIVITY, observedResult: ExpectedResult.ALLOWED,
      timestamp: new Date(telemetryPayload.timestamp), receivedAt: now, details: telemetryPayload.details,
    } }]]);
    expect(executions.markSent.mock.calls).toHaveLength(0);
    expect(executions.markError.mock.calls).toHaveLength(0);
    expect(executions.reserve.mock.calls).toHaveLength(0);
  });

  it.each(Object.keys(telemetryPayload))('rejects missing required %s and only evaluates fully correlated input', async key => {
    const input: Record<string, unknown> = { ...telemetryPayload };
    delete input[key];
    await expect(useCase.execute(input)).rejects.toBeInstanceOf(InvalidTelemetryError);
    if (['observedResult', 'timestamp', 'details'].includes(key)) {
      expect(evaluate).toHaveBeenCalledWith(execution.executionId, false);
    } else {
      expect(executions.findById.mock.calls).toHaveLength(0);
      expect(evaluate).not.toHaveBeenCalled();
    }
    expect(telemetry.execute.mock.calls).toHaveLength(0);
  });

  it.each([null, [], 'bad', 42, true])('rejects non-object %p', async input => {
    await expect(useCase.execute(input)).rejects.toBeInstanceOf(InvalidTelemetryError);
    expect(telemetry.execute.mock.calls).toHaveLength(0);
  });

  it.each([
    ['executionId', 'not-a-uuid'], ['testCaseId', 'not-a-uuid'], ['nodeId', 'node/other'],
    ['auditId', ' '], ['targetId', 'x'.repeat(101)], ['vector', 'OTHER'], ['observedResult', 'PASS'],
    ['timestamp', '2026-02-30T12:00:00Z'], ['timestamp', '2026-09-06'], ['timestamp', '2026-09-06T25:00:00Z'],
    ['timestamp', '2026-09-06T12:00:00'], ['details', null], ['details', []],
    ['details', { bad: undefined }], ['details', { bad: Infinity }], ['details', { bad: new Date() }],
  ])('rejects invalid %s=%p', async (key, value) => {
    await expect(useCase.execute({ ...telemetryPayload, [key]: value })).rejects.toBeInstanceOf(InvalidTelemetryError);
    expect(telemetry.execute.mock.calls).toHaveLength(0);
  });

  it.each([
    ['testCaseId', '67d79b29-e85d-4f7f-a63e-f1b9b1d9df30', 'TEST_CASE_MISMATCH'],
    ['nodeId', 'ESP32-02', 'NODE_MISMATCH'], ['auditId', 'OTHER', 'AUDIT_MISMATCH'],
    ['sourceNodeId', 'ESP32-02', 'SOURCE_MISMATCH'], ['targetId', 'OTHER', 'TARGET_MISMATCH'],
    ['vector', TestVector.TLS_AUDIT, 'VECTOR_MISMATCH'],
  ])('rejects inconsistent %s', async (key, value, code) => {
    await expect(useCase.execute({ ...telemetryPayload, [key]: value })).rejects.toMatchObject({ code });
    expect(telemetry.execute.mock.calls).toHaveLength(0);
  });

  it.each(['execution', 'node', 'testCase'])('rejects nonexistent %s', async kind => {
    if (kind === 'execution') executions.findById.mockResolvedValue(null);
    if (kind === 'node') nodes.findById.mockResolvedValue(null);
    if (kind === 'testCase') cases.findById.mockResolvedValue(null);
    await expect(useCase.execute(telemetryPayload)).rejects.toBeInstanceOf(InvalidTelemetryError);
    expect(telemetry.execute.mock.calls).toHaveLength(0);
  });

  it.each(['execution', 'node', 'testCase', 'telemetry'])('propagates %s storage failure to the adapter', async kind => {
    const error = new Error('private database information');
    if (kind === 'execution') executions.findById.mockRejectedValue(error);
    if (kind === 'node') nodes.findById.mockRejectedValue(error);
    if (kind === 'testCase') cases.findById.mockRejectedValue(error);
    if (kind === 'telemetry') telemetry.execute.mockRejectedValue(error);
    await expect(useCase.execute(telemetryPayload)).rejects.toBe(error);
    expect(executions.markSent.mock.calls).toHaveLength(0);
    expect(executions.markError.mock.calls).toHaveLength(0);
  });

  it.each(Object.values(ExpectedResult))('accepts domain observation %s independently of expected outcome', async observedResult => {
    await useCase.execute({ ...telemetryPayload, observedResult, timestamp: '2026-09-06T12:00:00.123Z' });
    expect(telemetry.execute.mock.calls[0]?.[0].event.observedResult).toBe(observedResult);
  });

  it('rejects cyclic technical detail without overflowing the stack', () => {
    const details: Record<string, unknown> = {};
    details.self = details;
    expect(() => validateTelemetry({ ...telemetryPayload, details })).toThrow(InvalidTelemetryError);
  });

  it.each([
    { executionId: '67d79b29-e85d-4f7f-a63e-f1b9b1d9df30' },
    { testCaseId: '67d79b29-e85d-4f7f-a63e-f1b9b1d9df30' },
    { nodeId: 'ESP32-02' }, { auditId: 'OTHER' }, { targetId: 'OTHER' },
  ])('does not fabricate evaluations for incomplete uncorrelated input %p', async change => {
    if ('executionId' in change) executions.findById.mockResolvedValue(null);
    await expect(useCase.execute({ ...telemetryPayload, ...change, observedResult: undefined })).rejects.toBeInstanceOf(InvalidTelemetryError);
    expect(evaluate).not.toHaveBeenCalled();
    expect(telemetry.execute.mock.calls).toHaveLength(0);
  });

  it('propagates failure to persist a correlated technical evaluation', async () => {
    evaluate.mockRejectedValue(new Error('evaluation unavailable'));
    await expect(useCase.execute({ ...telemetryPayload, observedResult: undefined })).rejects.toThrow('evaluation unavailable');
    expect(telemetry.execute.mock.calls).toHaveLength(0);
  });

  it('delegates optional producer identity and measured duration to HU-013', async () => {
    await useCase.execute({ ...telemetryPayload, eventId: 'event-1', durationMs: 0 });
    expect(telemetry.execute.mock.calls[0]?.[0].event).toMatchObject({ eventId: 'event-1', durationMs: 0 });
  });

  it.each([
    ['eventId', ''], ['eventId', 'x'.repeat(101)], ['eventId', null], ['eventId', 42],
    ['durationMs', -1], ['durationMs', 0.5], ['durationMs', 2147483648], ['durationMs', '12'],
    ['durationMs', null], ['durationMs', Infinity],
  ])('rejects invalid optional %s=%p before storage', async (key, value) => {
    await expect(useCase.execute({ ...telemetryPayload, [key]: value })).rejects.toBeInstanceOf(InvalidTelemetryError);
    expect(telemetry.execute.mock.calls).toHaveLength(0);
  });
});
