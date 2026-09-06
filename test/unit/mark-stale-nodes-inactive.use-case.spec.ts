import { MarkStaleNodesInactiveUseCase } from '../../src/modules/nodes/application/mark-stale-nodes-inactive.use-case';
import type { NodeActivityRepository } from '../../src/modules/nodes/application/ports/node-activity.repository';
import type { ClockPort } from '../../src/modules/nodes/application/ports/clock.port';
import type {
  NodeStatusChangedEvent,
  NodeStatusEventPublisherPort,
} from '../../src/modules/nodes/application/ports/node-status-event-publisher.port';
import { NodeStatus } from '../../src/modules/nodes/domain/node-status';
import type { Esp32Node } from '../../src/modules/nodes/domain/entities/esp32-node';

describe('MarkStaleNodesInactiveUseCase (HU-005 Criteria g-l, Concurrency)', () => {
  const timeoutMs = 15000;
  const now = new Date('2026-09-05T12:00:20.000Z');
  const cutoffDate = new Date('2026-09-05T12:00:05.000Z'); // 20s - 15s

  const makeNode = (nodeId: string, status: NodeStatus, lastActivityAt: Date): Esp32Node => ({
    nodeId,
    firmwareVersion: '1.0.0',
    ip: '192.168.10.10',
    logicalSegment: 'lab',
    status,
    lastActivityAt,
    errorReason: status === NodeStatus.ERROR ? 'Fault' : null,
    registeredAt: new Date('2026-09-05T11:00:00.000Z'),
    createdAt: new Date('2026-09-05T11:00:00.000Z'),
    updatedAt: lastActivityAt,
  });

  let repository: jest.Mocked<NodeActivityRepository>;
  let clock: jest.Mocked<ClockPort>;
  let publisher: jest.Mocked<NodeStatusEventPublisherPort>;
  let useCase: MarkStaleNodesInactiveUseCase;

  beforeEach(() => {
    repository = {
      findAll: jest.fn(),
      findById: jest.fn(),
      updateActivity: jest.fn(),
      updateStatus: jest.fn(),
      findStaleNodes: jest.fn(),
      markInactiveIfStale: jest.fn(),
    };
    clock = { now: jest.fn().mockReturnValue(now) };
    publisher = { publishStatusChanged: jest.fn() };
    useCase = new MarkStaleNodesInactiveUseCase(repository, clock, timeoutMs, publisher);
  });

  it('g) node whose lastActivityAt exceeds the timeout transitions to INACTIVE', async () => {
    const staleActive = makeNode('node-1', NodeStatus.ACTIVE, new Date('2026-09-05T12:00:00.000Z')); // 20s ago > 15s
    repository.findStaleNodes.mockResolvedValue([staleActive]);
    repository.markInactiveIfStale.mockResolvedValue({ ...staleActive, status: NodeStatus.INACTIVE });

    const result = await useCase.execute();

    expect(repository.findStaleNodes.mock.calls).toEqual([[cutoffDate]]);
    expect(repository.markInactiveIfStale.mock.calls).toEqual([['node-1', cutoffDate]]);
    expect(result).toHaveLength(1);
    expect(result[0]?.status).toBe(NodeStatus.INACTIVE);
    expect(publisher.publishStatusChanged.mock.calls[0]).toEqual<[NodeStatusChangedEvent]>([
      {
        nodeId: 'node-1',
        previousStatus: NodeStatus.ACTIVE,
        status: NodeStatus.INACTIVE,
        lastActivityAt: staleActive.lastActivityAt!,
      },
    ]);
  });

  it('h) node within the timeout threshold is not reported as stale and preserves its state', async () => {
    // Database query finds no stale nodes when all nodes are fresh
    repository.findStaleNodes.mockResolvedValue([]);

    const result = await useCase.execute();

    expect(result).toHaveLength(0);
    expect(repository.markInactiveIfStale.mock.calls).toHaveLength(0);
    expect(publisher.publishStatusChanged.mock.calls).toHaveLength(0);
  });

  it('i) ACTIVE -> INACTIVE transition works when heartbeat expires', async () => {
    const node = makeNode('node-active', NodeStatus.ACTIVE, new Date('2026-09-05T12:00:01.000Z'));
    repository.findStaleNodes.mockResolvedValue([node]);
    repository.markInactiveIfStale.mockResolvedValue({ ...node, status: NodeStatus.INACTIVE });

    await useCase.execute();

    expect(publisher.publishStatusChanged.mock.calls[0]?.[0]).toMatchObject({
      nodeId: 'node-active',
      previousStatus: NodeStatus.ACTIVE,
      status: NodeStatus.INACTIVE,
    });
  });

  it('j) EXECUTING -> INACTIVE: timeout overrides execution state, preventing stuck nodes', async () => {
    const executing = makeNode('node-executing', NodeStatus.EXECUTING, new Date('2026-09-05T12:00:02.000Z'));
    repository.findStaleNodes.mockResolvedValue([executing]);
    repository.markInactiveIfStale.mockResolvedValue({ ...executing, status: NodeStatus.INACTIVE });

    const result = await useCase.execute();

    expect(result[0]?.status).toBe(NodeStatus.INACTIVE);
    expect(publisher.publishStatusChanged.mock.calls[0]).toEqual<[NodeStatusChangedEvent]>([
      {
        nodeId: 'node-executing',
        previousStatus: NodeStatus.EXECUTING,
        status: NodeStatus.INACTIVE,
        lastActivityAt: executing.lastActivityAt!,
      },
    ]);
  });

  it('k) ERROR -> INACTIVE: timeout overrides error state when node stops sending heartbeat', async () => {
    const errorNode = makeNode('node-error', NodeStatus.ERROR, new Date('2026-09-05T12:00:03.000Z'));
    repository.findStaleNodes.mockResolvedValue([errorNode]);
    repository.markInactiveIfStale.mockResolvedValue({ ...errorNode, status: NodeStatus.INACTIVE });

    const result = await useCase.execute();

    expect(result[0]?.status).toBe(NodeStatus.INACTIVE);
    expect(publisher.publishStatusChanged.mock.calls[0]).toEqual<[NodeStatusChangedEvent]>([
      {
        nodeId: 'node-error',
        previousStatus: NodeStatus.ERROR,
        status: NodeStatus.INACTIVE,
        lastActivityAt: errorNode.lastActivityAt!,
      },
    ]);
  });

  it('l) node already INACTIVE does not generate duplicate transitions or duplicate events', async () => {
    const alreadyInactive = makeNode('node-inactive', NodeStatus.INACTIVE, new Date('2026-09-05T11:50:00.000Z'));
    // If findStaleNodes returns an already INACTIVE node (or defensively handled)
    repository.findStaleNodes.mockResolvedValue([alreadyInactive]);

    const result = await useCase.execute();

    expect(result).toHaveLength(0);
    expect(repository.markInactiveIfStale.mock.calls).toHaveLength(0);
    expect(publisher.publishStatusChanged.mock.calls).toHaveLength(0);
  });

  it('w) exactly one event is published per transitioned node', async () => {
    const nodeA = makeNode('node-a', NodeStatus.ACTIVE, new Date('2026-09-05T12:00:00.000Z'));
    const nodeB = makeNode('node-b', NodeStatus.EXECUTING, new Date('2026-09-05T12:00:01.000Z'));
    repository.findStaleNodes.mockResolvedValue([nodeA, nodeB]);
    repository.markInactiveIfStale
      .mockResolvedValueOnce({ ...nodeA, status: NodeStatus.INACTIVE })
      .mockResolvedValueOnce({ ...nodeB, status: NodeStatus.INACTIVE });

    const result = await useCase.execute();

    expect(result).toHaveLength(2);
    expect(publisher.publishStatusChanged.mock.calls).toHaveLength(2);
  });

  it('Concurrency: a more recent heartbeat is not overwritten by a timeout detection based on stale candidate info', async () => {
    // T0: scheduler finds candidate node-c with lastActivityAt = 12:00:00
    const staleCandidate = makeNode('node-c', NodeStatus.ACTIVE, new Date('2026-09-05T12:00:00.000Z'));
    repository.findStaleNodes.mockResolvedValue([staleCandidate]);

    // T1: between candidate discovery and update, a new heartbeat arrived!
    // markInactiveIfStale detects that lastActivityAt > cutoffDate and returns null
    repository.markInactiveIfStale.mockResolvedValue(null);

    const result = await useCase.execute();

    // The stale update was rejected due to newer activity; no status transition occurred
    expect(result).toHaveLength(0);
    expect(publisher.publishStatusChanged.mock.calls).toHaveLength(0);
  });
});
