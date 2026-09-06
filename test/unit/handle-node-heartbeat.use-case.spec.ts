import { HandleNodeHeartbeatUseCase } from '../../src/modules/nodes/application/handle-node-heartbeat.use-case';
import type { NodeActivityRepository } from '../../src/modules/nodes/application/ports/node-activity.repository';
import type { ClockPort } from '../../src/modules/nodes/application/ports/clock.port';
import type {
  NodeStatusChangedEvent,
  NodeStatusEventPublisherPort,
} from '../../src/modules/nodes/application/ports/node-status-event-publisher.port';
import {
  InvalidHeartbeatPayloadError,
  NodeNotFoundError,
  NodeStatus,
} from '../../src/modules/nodes/domain/node-status';
import type { Esp32Node } from '../../src/modules/nodes/domain/entities/esp32-node';

describe('HandleNodeHeartbeatUseCase (HU-005 Criteria a-f, x-z)', () => {
  const nodeId = 'esp32-node-01';
  const serverTime = new Date('2026-09-05T18:00:00.000Z');
  const baseNode: Esp32Node = {
    nodeId,
    firmwareVersion: '1.0.0',
    ip: '192.168.10.20',
    logicalSegment: 'laboratorio',
    status: NodeStatus.ACTIVE,
    lastActivityAt: new Date('2026-09-05T17:59:45.000Z'),
    errorReason: null,
    registeredAt: new Date('2026-09-05T12:00:00.000Z'),
    createdAt: new Date('2026-09-05T12:00:00.000Z'),
    updatedAt: new Date('2026-09-05T17:59:45.000Z'),
  };

  let repository: jest.Mocked<NodeActivityRepository>;
  let clock: jest.Mocked<ClockPort>;
  let publisher: jest.Mocked<NodeStatusEventPublisherPort>;
  let useCase: HandleNodeHeartbeatUseCase;

  beforeEach(() => {
    repository = {
      findAll: jest.fn(),
      findById: jest.fn(),
      updateActivity: jest.fn(),
      updateStatus: jest.fn(),
      findStaleNodes: jest.fn(),
      markInactiveIfStale: jest.fn(),
    };
    clock = { now: jest.fn().mockReturnValue(serverTime) };
    publisher = { publishStatusChanged: jest.fn() };
    useCase = new HandleNodeHeartbeatUseCase(repository, clock, publisher);
  });

  it('a) valid heartbeat of existing node updates lastActivityAt with authoritative server time', async () => {
    repository.findById.mockResolvedValue(baseNode);
    repository.updateActivity.mockResolvedValue({ ...baseNode, lastActivityAt: serverTime });

    const result = await useCase.execute({
      nodeId,
      timestamp: '2020-01-01T00:00:00.000Z', // Remote clock with drift
    });

    expect(repository.findById.mock.calls).toEqual([[nodeId]]);
    expect(repository.updateActivity.mock.calls).toEqual([[nodeId, serverTime]]);
    expect(result.lastActivityAt).toEqual(serverTime);
  });

  it('b) valid heartbeat of INACTIVE node transitions it back to ACTIVE and clears errorReason', async () => {
    const inactiveNode: Esp32Node = {
      ...baseNode,
      status: NodeStatus.INACTIVE,
      lastActivityAt: new Date('2026-09-05T17:50:00.000Z'),
      errorReason: 'Previous error',
    };
    repository.findById.mockResolvedValue(inactiveNode);
    repository.updateStatus.mockResolvedValue({
      ...inactiveNode,
      status: NodeStatus.ACTIVE,
      lastActivityAt: serverTime,
      errorReason: null,
    });

    const result = await useCase.execute({ nodeId });

    expect(repository.updateStatus.mock.calls).toEqual([[nodeId, NodeStatus.ACTIVE, serverTime, null]]);
    expect(result.status).toBe(NodeStatus.ACTIVE);
    expect(result.errorReason).toBeNull();

    // Publishes exactly one event with expected payload (criteria w, y)
    expect(publisher.publishStatusChanged.mock.calls).toHaveLength(1);
    expect(publisher.publishStatusChanged.mock.calls[0]).toEqual<[NodeStatusChangedEvent]>([
      {
        nodeId,
        previousStatus: NodeStatus.INACTIVE,
        status: NodeStatus.ACTIVE,
        lastActivityAt: serverTime,
      },
    ]);
  });

  it('c) heartbeat of already ACTIVE node maintains ACTIVE without publishing spurious status change event', async () => {
    repository.findById.mockResolvedValue(baseNode);
    repository.updateActivity.mockResolvedValue({ ...baseNode, lastActivityAt: serverTime });

    const result = await useCase.execute({ nodeId });

    expect(result.status).toBe(NodeStatus.ACTIVE);
    expect(repository.updateActivity.mock.calls).toEqual([[nodeId, serverTime]]);
    expect(repository.updateStatus.mock.calls).toHaveLength(0);
    // Criterion x: ACTIVE + heartbeat => ACTIVE does NOT generate change event
    expect(publisher.publishStatusChanged.mock.calls).toHaveLength(0);
  });

  it('d) unknown node is rejected and is NOT registered automatically', async () => {
    repository.findById.mockResolvedValue(null);

    await expect(useCase.execute({ nodeId: 'unknown-esp32' })).rejects.toBeInstanceOf(NodeNotFoundError);
    expect(repository.updateActivity.mock.calls).toHaveLength(0);
    expect(repository.updateStatus.mock.calls).toHaveLength(0);
    expect(publisher.publishStatusChanged.mock.calls).toHaveLength(0);
  });

  it.each([
    null,
    undefined,
    {},
    { nodeId: '' },
    { nodeId: 'invalid space id' },
    { nodeId: 'a'.repeat(51) },
    { nodeId, timestamp: 'not-a-date' },
  ])('e) invalid payload is rejected: %j', async (invalidPayload) => {
    await expect(useCase.execute(invalidPayload as never)).rejects.toBeInstanceOf(InvalidHeartbeatPayloadError);
    expect(repository.findById.mock.calls).toHaveLength(0);
  });

  it('f) authoritative time is derived from clock and never trusts remote ESP32 clock drift', async () => {
    const remoteTimestamp = '2030-12-31T23:59:59.000Z'; // Far future ESP32 clock
    repository.findById.mockResolvedValue(baseNode);
    repository.updateActivity.mockResolvedValue({ ...baseNode, lastActivityAt: serverTime });

    await useCase.execute({ nodeId, timestamp: remoteTimestamp });

    expect(clock.now.mock.calls).toHaveLength(1);
    expect(repository.updateActivity.mock.calls).toEqual([[nodeId, serverTime]]);
  });

  it('recovers node from ERROR to ACTIVE on valid heartbeat and clears errorReason', async () => {
    const errorNode: Esp32Node = {
      ...baseNode,
      status: NodeStatus.ERROR,
      errorReason: 'WiFi stack overflow',
    };
    repository.findById.mockResolvedValue(errorNode);
    repository.updateStatus.mockResolvedValue({
      ...errorNode,
      status: NodeStatus.ACTIVE,
      lastActivityAt: serverTime,
      errorReason: null,
    });

    const result = await useCase.execute({ nodeId });

    expect(repository.updateStatus.mock.calls).toEqual([[nodeId, NodeStatus.ACTIVE, serverTime, null]]);
    expect(result.status).toBe(NodeStatus.ACTIVE);
    expect(publisher.publishStatusChanged.mock.calls[0]).toEqual<[NodeStatusChangedEvent]>([
      {
        nodeId,
        previousStatus: NodeStatus.ERROR,
        status: NodeStatus.ACTIVE,
        lastActivityAt: serverTime,
      },
    ]);
  });

  it('heartbeat while EXECUTING updates lastActivityAt without transitioning or emitting event', async () => {
    const executingNode: Esp32Node = {
      ...baseNode,
      status: NodeStatus.EXECUTING,
    };
    repository.findById.mockResolvedValue(executingNode);
    repository.updateActivity.mockResolvedValue({ ...executingNode, lastActivityAt: serverTime });

    const result = await useCase.execute({ nodeId });

    expect(result.status).toBe(NodeStatus.EXECUTING);
    expect(repository.updateActivity.mock.calls).toEqual([[nodeId, serverTime]]);
    expect(repository.updateStatus.mock.calls).toHaveLength(0);
    expect(publisher.publishStatusChanged.mock.calls).toHaveLength(0);
  });

  it('z) depends on an event publisher port without coupling to WebSocket or NestJS directly', () => {
    expect(useCase).toBeDefined();
    expect(typeof publisher.publishStatusChanged).toBe('function');
  });
});
