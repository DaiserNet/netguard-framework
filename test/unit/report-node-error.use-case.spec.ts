import { ReportNodeErrorUseCase } from '../../src/modules/nodes/application/report-node-error.use-case';
import type { NodeActivityRepository } from '../../src/modules/nodes/application/ports/node-activity.repository';
import type {
  NodeStatusChangedEvent,
  NodeStatusEventPublisherPort,
} from '../../src/modules/nodes/application/ports/node-status-event-publisher.port';
import {
  InvalidNodeErrorReasonError,
  InvalidNodeStatusTransitionError,
  NodeNotFoundError,
  NodeStatus,
} from '../../src/modules/nodes/domain/node-status';
import type { Esp32Node } from '../../src/modules/nodes/domain/entities/esp32-node';

describe('ReportNodeErrorUseCase (HU-005 Criteria s-v)', () => {
  const nodeId = 'esp32-node-err';
  const lastActivity = new Date('2026-09-05T15:00:00.000Z');
  const validReason = 'Network socket closed unexpectedly';

  const makeNode = (status: NodeStatus): Esp32Node => ({
    nodeId,
    firmwareVersion: '1.0.0',
    ip: '192.168.10.40',
    logicalSegment: 'lab',
    status,
    lastActivityAt: lastActivity,
    errorReason: null,
    registeredAt: new Date('2026-09-05T10:00:00.000Z'),
    createdAt: new Date('2026-09-05T10:00:00.000Z'),
    updatedAt: lastActivity,
  });

  let repository: jest.Mocked<NodeActivityRepository>;
  let publisher: jest.Mocked<NodeStatusEventPublisherPort>;
  let useCase: ReportNodeErrorUseCase;

  beforeEach(() => {
    repository = {
      findAll: jest.fn(),
      findById: jest.fn(),
      updateActivity: jest.fn(),
      updateStatus: jest.fn(),
      findStaleNodes: jest.fn(),
      markInactiveIfStale: jest.fn(),
    };
    publisher = { publishStatusChanged: jest.fn() };
    useCase = new ReportNodeErrorUseCase(repository, publisher);
  });

  it('s, t) node transitions to ERROR with reason and the reason is persisted', async () => {
    const activeNode = makeNode(NodeStatus.ACTIVE);
    repository.findById.mockResolvedValue(activeNode);
    repository.updateStatus.mockResolvedValue({
      ...activeNode,
      status: NodeStatus.ERROR,
      errorReason: validReason,
    });

    const result = await useCase.execute({ nodeId, reason: validReason });

    expect(repository.updateStatus.mock.calls).toEqual([
      [nodeId, NodeStatus.ERROR, lastActivity, validReason, [NodeStatus.ACTIVE, NodeStatus.EXECUTING]],
    ]);
    expect(result.status).toBe(NodeStatus.ERROR);
    expect(result.errorReason).toBe(validReason);

    expect(publisher.publishStatusChanged.mock.calls[0]).toEqual<[NodeStatusChangedEvent]>([
      {
        nodeId,
        previousStatus: NodeStatus.ACTIVE,
        status: NodeStatus.ERROR,
        lastActivityAt: lastActivity,
      },
    ]);
  });

  it('reports error on EXECUTING node and transitions it to ERROR', async () => {
    const executingNode = makeNode(NodeStatus.EXECUTING);
    repository.findById.mockResolvedValue(executingNode);
    repository.updateStatus.mockResolvedValue({
      ...executingNode,
      status: NodeStatus.ERROR,
      errorReason: validReason,
    });

    const result = await useCase.execute({ nodeId, reason: validReason });

    expect(result.status).toBe(NodeStatus.ERROR);
    expect(publisher.publishStatusChanged.mock.calls[0]).toEqual<[NodeStatusChangedEvent]>([
      {
        nodeId,
        previousStatus: NodeStatus.EXECUTING,
        status: NodeStatus.ERROR,
        lastActivityAt: lastActivity,
      },
    ]);
  });

  it('rejects reporting error on INACTIVE node', async () => {
    repository.findById.mockResolvedValue(makeNode(NodeStatus.INACTIVE));

    await expect(useCase.execute({ nodeId, reason: validReason })).rejects.toBeInstanceOf(
      InvalidNodeStatusTransitionError,
    );
    expect(repository.updateStatus.mock.calls).toHaveLength(0);
    expect(publisher.publishStatusChanged.mock.calls).toHaveLength(0);
  });

  it.each([
    '',
    '   ',
    null,
    undefined,
    12345,
    'x'.repeat(256), // Exceeds max length
  ])('u) empty, whitespace-only or invalid reason is rejected: %p', async (invalidReason) => {
    await expect(
      useCase.execute({ nodeId, reason: invalidReason as unknown as string }),
    ).rejects.toBeInstanceOf(InvalidNodeErrorReasonError);
    expect(repository.findById.mock.calls).toHaveLength(0);
    expect(repository.updateStatus.mock.calls).toHaveLength(0);
  });

  it('rejects error reporting for unknown node', async () => {
    repository.findById.mockResolvedValue(null);

    await expect(useCase.execute({ nodeId: 'unknown', reason: validReason })).rejects.toBeInstanceOf(
      NodeNotFoundError,
    );
  });
});
