import type { TopologyEdge } from '../../domain/logical-topology';
export const EDGE_REPOSITORY = Symbol('EDGE_REPOSITORY');
export interface EdgeRepository {
  findAll(): Promise<TopologyEdge[]>;
  findById(id: string): Promise<TopologyEdge | null>;
  create(value: TopologyEdge): Promise<TopologyEdge>;
}
