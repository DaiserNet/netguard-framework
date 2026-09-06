import type { Esp32Node } from '../../domain/entities/esp32-node';
import type { NodeStatus } from '../../domain/node-status';

export const NODE_ACTIVITY_REPOSITORY = Symbol('NODE_ACTIVITY_REPOSITORY');

export interface NodeActivityRepository {
  findAll(): Promise<Esp32Node[]>;
  findById(nodeId: string): Promise<Esp32Node | null>;
  updateActivity(nodeId: string, lastActivityAt: Date): Promise<Esp32Node | null>;
  updateStatus(
    nodeId: string,
    newStatus: NodeStatus,
    lastActivityAt: Date,
    errorReason?: string | null,
    expectedCurrentStatus?: NodeStatus | NodeStatus[],
  ): Promise<Esp32Node | null>;
  findStaleNodes(cutoffDate: Date): Promise<Esp32Node[]>;
  markInactiveIfStale(nodeId: string, cutoffDate: Date): Promise<Esp32Node | null>;
}
