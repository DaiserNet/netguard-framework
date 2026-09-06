import { NodeStatus } from '../domain/node-status';
import type { ClockPort } from './ports/clock.port';
import type { NodeActivityRepository } from './ports/node-activity.repository';
import type { NodeStatusEventPublisherPort } from './ports/node-status-event-publisher.port';
import type { Esp32Node } from '../domain/entities/esp32-node';

export class MarkStaleNodesInactiveUseCase {
  constructor(
    private readonly nodes: NodeActivityRepository,
    private readonly clock: ClockPort,
    private readonly heartbeatTimeoutMs: number,
    private readonly statusPublisher?: NodeStatusEventPublisherPort,
  ) {}

  async execute(): Promise<Esp32Node[]> {
    const now = this.clock.now();
    const cutoffDate = new Date(now.getTime() - this.heartbeatTimeoutMs);

    const candidates = await this.nodes.findStaleNodes(cutoffDate);
    const transitioned: Esp32Node[] = [];

    for (const candidate of candidates) {
      const previousStatus = candidate.status ?? NodeStatus.ACTIVE;
      if (previousStatus === NodeStatus.INACTIVE) {
        continue;
      }

      // Concurrency protection: update only if lastActivityAt <= cutoffDate and status != INACTIVE.
      const updated = await this.nodes.markInactiveIfStale(candidate.nodeId, cutoffDate);
      if (!updated) {
        // A newer heartbeat arrived concurrently and refreshed lastActivityAt; skip stale update.
        continue;
      }

      transitioned.push(updated);

      if (this.statusPublisher) {
        await this.statusPublisher.publishStatusChanged({
          nodeId: candidate.nodeId,
          previousStatus,
          status: NodeStatus.INACTIVE,
          lastActivityAt: updated.lastActivityAt ?? candidate.lastActivityAt ?? now,
        });
      }
    }

    return transitioned;
  }
}
