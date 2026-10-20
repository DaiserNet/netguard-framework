import { MarkNodeExecutingUseCase } from '../../src/modules/nodes/application/mark-node-executing.use-case';
import { MarkNodeActiveUseCase } from '../../src/modules/nodes/application/mark-node-active.use-case';
import type { NodeActivityRepository } from '../../src/modules/nodes/application/ports/node-activity.repository';
import type {
  NodeStatusChangedEvent,
  NodeStatusEventPublisherPort,
} from '../../src/modules/nodes/application/ports/node-status-event-publisher.port';
import {
  InvalidNodeStatusTransitionError,
  NodeNotFoundError,
  NodeStatus,
} from '../../src/modules/nodes/domain/node-status';
import type { Esp32Node } from '../../src/modules/nodes/domain/entities/esp32-node';

describe('Node Execution & Completion Transitions (HU-005 Criteria m-r)', () => {
  const nodeId = 'esp32-node-exec';
  const lastActivity = new Date('2026-09-05T14:00:00.000Z');

  const makeNode = (status: NodeStatus): Esp32Node => ({
    nodeId,
    firmwareVersion: '1.0.0',
    ip: '192.168.10.30',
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
  let markExecuting: MarkNodeExecutingUseCase;
  let markActive: MarkNodeActiveUseCase;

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
    markExecuting = new MarkNodeExecutingUseCase(repository, publisher);
    markActive = new MarkNodeActiveUseCase(repository, publisher);
  });

  describe('MarkNodeExecutingUseCase', () => {
    it('m) ACTIVE -> EXECUTING is allowed and transitions the node', async () => {
      const activeNode = makeNode(NodeStatus.ACTIVE);
      repository.findById.mockResolvedValue(activeNode);
      repository.updateStatus.mockResolvedValue({ ...activeNode, status: NodeStatus.EXECUTING });

      const result = await markExecuting.execute(nodeId);

      expect(repository.updateStatus.mock.calls).toEqual([
        [nodeId, NodeStatus.EXECUTING, lastActivity, null, NodeStatus.ACTIVE],
      ]);
      expect(result.status).toBe(NodeStatus.EXECUTING);
      expect(publisher.publishStatusChanged.mock.calls[0]).toEqual<[NodeStatusChangedEvent]>([
        {
          nodeId,
          previousStatus: NodeStatus.ACTIVE,
          status: NodeStatus.EXECUTING,
          lastActivityAt: lastActivity,
        },
      ]);
    });

    it('n) INACTIVE -> EXECUTING is rejected', async () => {
      repository.findById.mockResolvedValue(makeNode(NodeStatus.INACTIVE));

      await expect(markExecuting.execute(nodeId)).rejects.toBeInstanceOf(InvalidNodeStatusTransitionError);
      expect(repository.updateStatus.mock.calls).toHaveLength(0);
      expect(publisher.publishStatusChanged.mock.calls).toHaveLength(0);
    });

    it('o) ERROR -> EXECUTING is rejected', async () => {
      repository.findById.mockResolvedValue(makeNode(NodeStatus.ERROR));

      await expect(markExecuting.execute(nodeId)).rejects.toBeInstanceOf(InvalidNodeStatusTransitionError);
      expect(repository.updateStatus.mock.calls).toHaveLength(0);
      expect(publisher.publishStatusChanged.mock.calls).toHaveLength(0);
    });

    it('p) EXECUTING -> EXECUTING is rejected (cannot start simultaneous audit test)', async () => {
      repository.findById.mockResolvedValue(makeNode(NodeStatus.EXECUTING));

      await expect(markExecuting.execute(nodeId)).rejects.toBeInstanceOf(InvalidNodeStatusTransitionError);
      expect(repository.updateStatus.mock.calls).toHaveLength(0);
      expect(publisher.publishStatusChanged.mock.calls).toHaveLength(0);
    });

    it('rejects execution on unknown node', async () => {
      repository.findById.mockResolvedValue(null);

      await expect(markExecuting.execute('unknown')).rejects.toBeInstanceOf(NodeNotFoundError);
    });
  });

  describe('MarkNodeActiveUseCase', () => {
    it('q) EXECUTING -> ACTIVE succeeds after successful audit test completion', async () => {
      const executingNode = makeNode(NodeStatus.EXECUTING);
      repository.findById.mockResolvedValue(executingNode);
      repository.updateStatus.mockResolvedValue({ ...executingNode, status: NodeStatus.ACTIVE });

      const result = await markActive.execute(nodeId);

      expect(repository.updateStatus.mock.calls).toEqual([
        [nodeId, NodeStatus.ACTIVE, lastActivity, null, NodeStatus.EXECUTING],
      ]);
      expect(result.status).toBe(NodeStatus.ACTIVE);
      expect(publisher.publishStatusChanged.mock.calls[0]).toEqual<[NodeStatusChangedEvent]>([
        {
          nodeId,
          previousStatus: NodeStatus.EXECUTING,
          status: NodeStatus.ACTIVE,
          lastActivityAt: lastActivity,
        },
      ]);
    });

    it.each([NodeStatus.ACTIVE, NodeStatus.INACTIVE, NodeStatus.ERROR])(
      'r) invalid transition towards ACTIVE via MarkNodeActiveUseCase from %s is rejected',
      async (invalidInitialStatus) => {
        repository.findById.mockResolvedValue(makeNode(invalidInitialStatus));

        await expect(markActive.execute(nodeId)).rejects.toBeInstanceOf(InvalidNodeStatusTransitionError);
        expect(repository.updateStatus.mock.calls).toHaveLength(0);
        expect(publisher.publishStatusChanged.mock.calls).toHaveLength(0);
      },
    );

    it('rejects completion on unknown node', async () => {
      repository.findById.mockResolvedValue(null);

      await expect(markActive.execute('unknown')).rejects.toBeInstanceOf(NodeNotFoundError);
    });
  });
});
