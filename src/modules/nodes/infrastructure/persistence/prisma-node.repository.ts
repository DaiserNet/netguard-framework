import { Injectable } from '@nestjs/common';
import type { NodeRepository } from '../../application/ports/node.repository';
import type { NodeActivityRepository } from '../../application/ports/node-activity.repository';
import type { Esp32Node, NodeRegistration } from '../../domain/entities/esp32-node';
import { NodeStatus } from '../../domain/node-status';
import { PrismaService } from '../../../../shared/infrastructure/persistence/prisma.service';
import type { Prisma } from '../../../../generated/prisma/client';

@Injectable()
export class PrismaNodeRepository implements NodeRepository, NodeActivityRepository {
  constructor(private readonly prisma: PrismaService) {}

  async register(registration: NodeRegistration): Promise<Esp32Node> {
    const now = new Date();
    const data = {
      firmwareVersion: registration.firmwareVersion,
      ip: registration.ip,
      logicalSegment: registration.logicalSegment,
      registeredAt: now,
      status: NodeStatus.ACTIVE,
      lastActivityAt: now,
      errorReason: null,
    };

    // One database upsert: no read-before-write race and no nested operations.
    return this.prisma.esp32Node.upsert({
      where: { nodeId: registration.nodeId },
      create: { nodeId: registration.nodeId, ...data },
      update: data,
    });
  }

  async findById(nodeId: string): Promise<Esp32Node | null> {
    return this.prisma.esp32Node.findUnique({ where: { nodeId } });
  }

  async findAll(): Promise<Esp32Node[]> {
    return this.prisma.esp32Node.findMany({
      orderBy: { registeredAt: 'asc' },
    });
  }

  async updateActivity(nodeId: string, lastActivityAt: Date): Promise<Esp32Node | null> {
    const updated = await this.prisma.esp32Node.updateMany({
      where: {
        nodeId,
        lastActivityAt: { lte: lastActivityAt },
      },
      data: {
        lastActivityAt,
      },
    });
    if (updated.count === 0) return null;
    return this.findById(nodeId);
  }

  async updateStatus(
    nodeId: string,
    newStatus: NodeStatus,
    lastActivityAt: Date,
    errorReason: string | null = null,
    expectedCurrentStatus?: NodeStatus | NodeStatus[],
  ): Promise<Esp32Node | null> {
    const where: Prisma.Esp32NodeWhereInput = { nodeId };
    if (expectedCurrentStatus) {
      const allowed = Array.isArray(expectedCurrentStatus) ? expectedCurrentStatus : [expectedCurrentStatus];
      where.status = { in: allowed };
    }

    const updated = await this.prisma.esp32Node.updateMany({
      where,
      data: {
        status: newStatus,
        lastActivityAt,
        errorReason,
      },
    });
    if (updated.count === 0) return null;
    return this.findById(nodeId);
  }

  async findStaleNodes(cutoffDate: Date): Promise<Esp32Node[]> {
    return this.prisma.esp32Node.findMany({
      where: {
        status: { not: NodeStatus.INACTIVE },
        lastActivityAt: { lte: cutoffDate },
      },
      orderBy: { lastActivityAt: 'asc' },
    });
  }

  async markInactiveIfStale(nodeId: string, cutoffDate: Date): Promise<Esp32Node | null> {
    const node = await this.prisma.esp32Node.findUnique({ where: { nodeId } });
    if (!node || node.status === NodeStatus.INACTIVE || node.lastActivityAt > cutoffDate) {
      return null;
    }

    const updateResult = await this.prisma.esp32Node.updateMany({
      where: {
        nodeId,
        status: { not: NodeStatus.INACTIVE },
        lastActivityAt: { lte: cutoffDate },
      },
      data: {
        status: NodeStatus.INACTIVE,
      },
    });

    if (updateResult.count === 0) return null;
    return { ...node, status: NodeStatus.INACTIVE };
  }
}
