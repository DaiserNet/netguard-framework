import { Injectable } from '@nestjs/common';
import type { NodeRepository } from '../../application/ports/node.repository';
import type { Esp32Node, NodeRegistration } from '../../domain/entities/esp32-node';
import { PrismaService } from '../../../../shared/infrastructure/persistence/prisma.service';

@Injectable()
export class PrismaNodeRepository implements NodeRepository {
  constructor(private readonly prisma: PrismaService) {}

  async register(registration: NodeRegistration): Promise<Esp32Node> {
    const data = {
      firmwareVersion: registration.firmwareVersion,
      ip: registration.ip,
      logicalSegment: registration.logicalSegment,
      registeredAt: new Date(),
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
}
