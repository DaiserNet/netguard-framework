import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../../shared/infrastructure/persistence/prisma.service';
import type { SegmentRepository } from '../../application/ports/segment.repository';
import type { NetworkSegment } from '../../domain/logical-topology';
import { topologyWrite } from './topology-persistence-error';
@Injectable()
export class PrismaSegmentRepository implements SegmentRepository {
  constructor(private readonly prisma: PrismaService) {}
  findAll(): Promise<NetworkSegment[]> { return this.prisma.networkSegment.findMany({ orderBy: { id: 'asc' } }); }
  findById(id: string): Promise<NetworkSegment | null> { return this.prisma.networkSegment.findUnique({ where: { id } }); }
  create(value: NetworkSegment): Promise<NetworkSegment> { return topologyWrite(() => this.prisma.networkSegment.create({ data: value })); }
}
