import { InvalidNodeStatusTransitionError, NodeNotFoundError, NodeStatus } from '../domain/node-status';
import type { NodeActivityRepository } from './ports/node-activity.repository';
import type { NodeStatusEventPublisherPort } from './ports/node-status-event-publisher.port';
import type { Esp32Node } from '../domain/entities/esp32-node';

export class MarkNodeExecutingUseCase {
  constructor(
    private readonly nodes: NodeActivityRepository,
    private readonly statusPublisher?: NodeStatusEventPublisherPort,
  ) {}

  async execute(nodeId: string): Promise<Esp32Node> {
    const node = await this.nodes.findById(nodeId);
    if (!node) {
      throw new NodeNotFoundError(nodeId);
    }

    const currentStatus = node.status ?? NodeStatus.ACTIVE;
    if (currentStatus !== NodeStatus.ACTIVE) {
      throw new InvalidNodeStatusTransitionError(
        `Cannot start execution on node '${nodeId}' with status '${currentStatus}'. Only ACTIVE nodes can transition to EXECUTING.`,
      );
    }

    const lastActivity = node.lastActivityAt ?? new Date();
    const updated = await this.nodes.updateStatus(
      nodeId,
      NodeStatus.EXECUTING,
      lastActivity,
      null,
      NodeStatus.ACTIVE,
    );

    const result = updated ?? {
      ...node,
      status: NodeStatus.EXECUTING,
      lastActivityAt: lastActivity,
      errorReason: null,
    };

    if (this.statusPublisher) {
      await this.statusPublisher.publishStatusChanged({
        nodeId: node.nodeId,
        previousStatus: NodeStatus.ACTIVE,
        status: NodeStatus.EXECUTING,
        lastActivityAt: lastActivity,
      });
    }

    return result;
  }
}
