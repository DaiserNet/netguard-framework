import {
  InvalidNodeStatusTransitionError,
  NodeNotFoundError,
  NodeStatus,
  validateErrorReason,
} from '../domain/node-status';
import type { NodeActivityRepository } from './ports/node-activity.repository';
import type { NodeStatusEventPublisherPort } from './ports/node-status-event-publisher.port';
import type { Esp32Node } from '../domain/entities/esp32-node';

export interface ReportNodeErrorInput {
  readonly nodeId: string;
  readonly reason: string;
}

export class ReportNodeErrorUseCase {
  constructor(
    private readonly nodes: NodeActivityRepository,
    private readonly statusPublisher?: NodeStatusEventPublisherPort,
  ) {}

  async execute(input: ReportNodeErrorInput): Promise<Esp32Node> {
    const reason = validateErrorReason(input.reason);

    const node = await this.nodes.findById(input.nodeId);
    if (!node) {
      throw new NodeNotFoundError(input.nodeId);
    }

    const currentStatus = node.status ?? NodeStatus.ACTIVE;
    if (currentStatus === NodeStatus.INACTIVE) {
      throw new InvalidNodeStatusTransitionError(
        `Cannot report error for INACTIVE node '${input.nodeId}'. Node must be active or executing to report an error.`,
      );
    }

    const lastActivity = node.lastActivityAt ?? new Date();
    const updated = await this.nodes.updateStatus(
      input.nodeId,
      NodeStatus.ERROR,
      lastActivity,
      reason,
      [NodeStatus.ACTIVE, NodeStatus.EXECUTING],
    );

    const result = updated ?? {
      ...node,
      status: NodeStatus.ERROR,
      lastActivityAt: lastActivity,
      errorReason: reason,
    };

    if (this.statusPublisher) {
      await this.statusPublisher.publishStatusChanged({
        nodeId: node.nodeId,
        previousStatus: currentStatus,
        status: NodeStatus.ERROR,
        lastActivityAt: lastActivity,
      });
    }

    return result;
  }
}
