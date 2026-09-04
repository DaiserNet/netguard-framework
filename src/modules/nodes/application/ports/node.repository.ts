import type { Esp32Node, NodeRegistration } from '../../domain/entities/esp32-node';

export const NODE_REPOSITORY = Symbol('NODE_REPOSITORY');

export interface NodeRepository {
  /** Atomic upsert by exact nodeId. Preserve identity/createdAt; refresh metadata and registration time. */
  register(registration: NodeRegistration): Promise<Esp32Node>;
  findById(nodeId: string): Promise<Esp32Node | null>;
}
