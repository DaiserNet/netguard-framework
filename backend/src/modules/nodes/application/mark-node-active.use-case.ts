import { InvalidNodeStatusTransitionError, NodeNotFoundError, NodeStatus } from '../domain/node-status';
import type { NodeActivityRepository } from './ports/node-activity.repository';
import type { NodeStatusEventPublisherPort } from './ports/node-status-event-publisher.port';
import type { Esp32Node } from '../domain/entities/esp32-node';

export class MarkNodeActiveUseCase {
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
    if (currentStatus !== NodeStatus.EXECUTING) {
      throw new InvalidNodeStatusTransitionError(
        `Cannot complete execution on node '${nodeId}' with status '${currentStatus}'. Only EXECUTING nodes can return to ACTIVE.`,
      );
    }

    const lastActivity = node.lastActivityAt ?? new Date();
    const updated = await this.nodes.updateStatus(
      nodeId,
      NodeStatus.ACTIVE,
      lastActivity,
      null,
      NodeStatus.EXECUTING,
    );

    const result = updated ?? {
      ...node,
      status: NodeStatus.ACTIVE,
      lastActivityAt: lastActivity,
      errorReason: null,
    };

    if (this.statusPublisher) {
      await this.statusPublisher.publishStatusChanged({
        nodeId: node.nodeId,
        previousStatus: NodeStatus.EXECUTING,
        status: NodeStatus.ACTIVE,
        lastActivityAt: lastActivity,
      });
    }

    return result;
  }
}
