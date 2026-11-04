import { Inject, Injectable, Logger, NotFoundException, Optional, type OnModuleInit } from '@nestjs/common';
import { AuditEventsGateway } from '../events/audit-events.gateway';
import { ConfigService } from '@nestjs/config';
import { Cron, CronExpression } from '@nestjs/schedule';
import { Environment } from '../../config/environment';
import { PrismaService } from '../../shared/infrastructure/persistence/prisma.service';
import { MESSAGE_SUBSCRIBER, type MessageSubscriberPort } from '../../shared/application/ports/message-subscriber.port';
import { NodeStatus, type Esp32Node } from '../../generated/prisma/client';
import { RegisterNodeDto } from './dto/register-node.dto';

@Injectable()
export class NodesService implements OnModuleInit {
  private readonly logger = new Logger(NodesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService<Environment, true>,
    @Inject(MESSAGE_SUBSCRIBER) private readonly subscriber: MessageSubscriberPort,
    @Optional() private readonly eventsGateway?: AuditEventsGateway,
  ) {}

  async onModuleInit(): Promise<void> {
    try {
      await this.subscriber.subscribe('netguard/nodes/+/heartbeat', (topic, payload) =>
        this.processHeartbeat(topic, payload),
      );
    } catch {
      this.logger.warn('No fue posible suscribir inmediatamente al topico de heartbeats');
    }
    this.logger.log('Suscrito exitosamente al canal de heartbeats: netguard/nodes/+/heartbeat');
  }

  async register(dto: RegisterNodeDto): Promise<Esp32Node> {
    const ip = dto.ipAddress || dto.ip;
    const logicalSegment = dto.logicalSegment || dto.segmentId || dto.logical_segment;
    const now = new Date();

    const nodeResult = await this.prisma.esp32Node.upsert({
      where: { nodeId: dto.nodeId },
      create: {
        nodeId: dto.nodeId,
        firmwareVersion: dto.firmwareVersion,
        ip: ip!,
        logicalSegment: logicalSegment!,
        status: NodeStatus.ACTIVE,
        registeredAt: now,
        lastActivityAt: now,
        errorReason: null,
      },
      update: {
        firmwareVersion: dto.firmwareVersion,
        ip: ip!,
        logicalSegment: logicalSegment!,
        status: NodeStatus.ACTIVE,
        lastActivityAt: now,
        errorReason: null,
      },
    });
    this.eventsGateway?.emitNodeStatus({ nodeId: nodeResult.nodeId, status: nodeResult.status, ip: nodeResult.ip });
    this.eventsGateway?.emitNodeStatusChanged({
      eventType: 'node.status.changed',
      version: 1,
      occurredAt: now.toISOString(),
      nodeId: nodeResult.nodeId,
      payload: { status: nodeResult.status },
    });
    return nodeResult;
  }

  async findAll(): Promise<Esp32Node[]> {
    return this.prisma.esp32Node.findMany({
      orderBy: { nodeId: 'asc' },
    });
  }

  async findById(nodeId: string): Promise<Esp32Node> {
    const node = await this.prisma.esp32Node.findUnique({
      where: { nodeId },
    });
    if (!node) {
      throw new NotFoundException(`Sonda con ID ${nodeId} no encontrada`);
    }
    return node;
  }

  async processHeartbeat(topic: string, payload: Uint8Array): Promise<void> {
    const parts = topic.split('/');
    const topicNodeId = parts.length >= 3 ? parts[2] : null;

    let parsed: Record<string, unknown> = {};
    try {
      const text = Buffer.from(payload).toString('utf-8').trim();
      if (text) {
        parsed = JSON.parse(text) as Record<string, unknown>;
      }
    } catch {
      // Formato no JSON; se asume heartbeat basico referenciado por el topico
    }

    const nodeId = (typeof parsed.nodeId === 'string' && parsed.nodeId) || topicNodeId;
    if (!nodeId) return;

    const existing = await this.prisma.esp32Node.findUnique({ where: { nodeId } });
    if (!existing) return;

    // Regla de transicion de estados para heartbeats entrantes
    let targetStatus = existing.status;
    let errorReason = existing.errorReason;

    if (parsed.status === NodeStatus.ERROR || parsed.status === 'ERROR' || typeof parsed.errorReason === 'string') {
      targetStatus = NodeStatus.ERROR;
      errorReason = typeof parsed.errorReason === 'string' ? parsed.errorReason : (existing.errorReason || 'Fallo reportado por la sonda');
    } else if (parsed.status === NodeStatus.EXECUTING || parsed.status === 'EXECUTING') {
      targetStatus = NodeStatus.EXECUTING;
      errorReason = null;
    } else if (existing.status === NodeStatus.INACTIVE || existing.status === NodeStatus.ACTIVE) {
      targetStatus = NodeStatus.ACTIVE;
      errorReason = null;
    }

    await this.prisma.esp32Node.update({
      where: { nodeId },
      data: {
        lastActivityAt: new Date(),
        status: targetStatus,
        errorReason,
        ...(typeof parsed.firmwareVersion === 'string' ? { firmwareVersion: parsed.firmwareVersion } : {}),
      },
    });
    this.logger.log(`💓 Heartbeat recibido de sonda '${nodeId}' -> Estado: ${targetStatus}`);
    this.eventsGateway?.emitNodeStatus({ nodeId, status: targetStatus });
    this.eventsGateway?.emitNodeStatusChanged({
      eventType: 'node.status.changed',
      version: 1,
      occurredAt: new Date().toISOString(),
      nodeId,
      payload: { status: targetStatus },
    });
  }

  @Cron(CronExpression.EVERY_5_SECONDS)
  async handleInactivityCron(): Promise<void> {
    await this.checkInactiveNodes();
  }

  // Calculo de umbral para detectar sondas inactivas en ACTIVE o EXECUTING
  async checkInactiveNodes(customTimeoutMs?: number): Promise<number> {
    const timeoutMs =
      customTimeoutMs ??
      this.config.get('NODE_HEARTBEAT_TIMEOUT_MS', { infer: true }) ??
      15000;
    const threshold = new Date(Date.now() - timeoutMs);

    const updated = await this.prisma.esp32Node.updateMany({
      where: {
        status: { in: [NodeStatus.ACTIVE, NodeStatus.EXECUTING] },
        lastActivityAt: { lt: threshold },
      },
      data: {
        status: NodeStatus.INACTIVE,
      },
    });

    if (updated.count > 0) {
      this.logger.warn(`Sondas en transicion a INACTIVE por timeout: ${updated.count}`);
    }

    return updated.count;
  }
}
