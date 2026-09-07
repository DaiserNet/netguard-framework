import type { NetworkSegment } from '../../domain/logical-topology';
export const SEGMENT_REPOSITORY = Symbol('SEGMENT_REPOSITORY');
export interface SegmentRepository {
  findAll(): Promise<NetworkSegment[]>;
  findById(id: string): Promise<NetworkSegment | null>;
  create(value: NetworkSegment): Promise<NetworkSegment>;
}
