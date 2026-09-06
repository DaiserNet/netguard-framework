import { type NodeHeartbeatInput, validateNodeHeartbeat } from '../domain/node-heartbeat';
import { NodeNotFoundError, NodeStatus } from '../domain/node-status';
import type { ClockPort } from './ports/clock.port';
import type { NodeActivityRepository } from './ports/node-activity.repository';
import type { NodeStatusEventPublisherPort } from './ports/node-status-event-publisher.port';
import type { Esp32Node } from '../domain/entities/esp32-node';

export class HandleNodeHeartbeatUseCase {
  constructor(
    private readonly nodes: NodeActivityRepository,
    private readonly clock: ClockPort,
    private readonly statusPublisher?: NodeStatusEventPublisherPort,
  ) {}

  async execute(input: NodeHeartbeatInput): Promise<Esp32Node> {
    validateNodeHeartbeat(input);

    // Use authoritative server time: never rely blindly on ESP32 clock.
    const serverNow = this.clock.now();

    const node = await this.nodes.findById(input.nodeId);
    if (!node) {
      throw new NodeNotFoundError(input.nodeId);
    }

    const previousStatus = node.status ?? NodeStatus.ACTIVE;

    if (previousStatus === NodeStatus.ACTIVE || previousStatus === NodeStatus.EXECUTING) {
      // Node is already active or in execution: update lastActivityAt without publishing status changed event.
      const updated = await this.nodes.updateActivity(node.nodeId, serverNow);
      return updated ?? { ...node, lastActivityAt: serverNow };
    }

    if (previousStatus === NodeStatus.INACTIVE || previousStatus === NodeStatus.ERROR) {
      // Node was inactive or recovering from error: transition to ACTIVE, clear errorReason.
      const updated = await this.nodes.updateStatus(node.nodeId, NodeStatus.ACTIVE, serverNow, null);
      const result = updated ?? {
        ...node,
        status: NodeStatus.ACTIVE,
        lastActivityAt: serverNow,
        errorReason: null,
      };

      if (this.statusPublisher) {
        await this.statusPublisher.publishStatusChanged({
          nodeId: node.nodeId,
          previousStatus,
          status: NodeStatus.ACTIVE,
          lastActivityAt: serverNow,
        });
      }

      return result;
    }

    return node;
  }
}
