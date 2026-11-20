import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  type OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { Environment } from '../../config/environment';
import { NodeStatus, NodeType, type Esp32Node } from '../../generated/prisma/client';
import { MESSAGE_SUBSCRIBER, type MessageSubscriberPort } from '../../shared/application/ports/message-subscriber.port';
import { PrismaService } from '../../shared/infrastructure/persistence/prisma.service';
import { AuditEventsGateway } from '../events/audit-events.gateway';
import { HeartbeatPayloadDto } from './dto/heartbeat-payload.dto';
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

  /**
   * Registro e inventario de sondas fisicas y edge (ESP32 y Orange Pi Zero 3) - BE-02 / NE-30
   *
   * NOTA DE SEGURIDAD Y CONTROL COMPENSATORIO (BE-02):
   * Este endpoint es deliberadamente accesible sin token JWT de operador para posibilitar el
   * autoregistro desatendido y plug-and-play de sondas de hardware al arrancar en el laboratorio.
   * Los riesgos de suplantacion se mitigan mediante los siguientes controles compensatorios de red:
   * 1. Aislamiento y segmentacion de Capa 2/3 controlados por el firewall perimetral OPNsense.
   * 2. Rechazo explicito de segmentos no autorizados o externos (WAN / INTERNET).
   * 3. Toda interaccion operativa subsiguiente (ordenes de prueba y telemetria) requiere TLS mutuo
   *    y credenciales dedicadas en el broker EMQX.
   */
  async register(dto: RegisterNodeDto): Promise<Esp32Node> {
    const ip = dto.ipAddress || dto.ip;
    const rawSegment = dto.logicalSegment || dto.segmentId || dto.logical_segment;
    const logicalSegment = typeof rawSegment === 'string' ? rawSegment.trim() : '';

    if (!logicalSegment) {
      throw new BadRequestException('El segmento logico es requerido');
    }

    const FORBIDDEN_SEGMENTS = ['WAN', 'INTERNET', 'PUBLIC', 'EXTERNAL'];
    if (FORBIDDEN_SEGMENTS.includes(logicalSegment.toUpperCase())) {
      throw new BadRequestException(`El segmento '${logicalSegment}' no esta autorizado en el entorno Air-Gapped.`);
    }

    const nodeType = dto.nodeType || NodeType.ESP32;

    const capabilities =
      Array.isArray(dto.capabilities) && dto.capabilities.length > 0
        ? dto.capabilities
        : nodeType === NodeType.ORANGE_PI
          ? ['TCP_CONNECT', 'TCP_PORT_CHECK', 'LIMITED_RECON', 'DNS_CHECK', 'TLS_CHECK', 'PCAP']
          : ['CONNECTIVITY', 'TCP_CONNECT', 'LIMITED_RECON'];

    const architecture =
      dto.architecture || (nodeType === NodeType.ORANGE_PI ? 'arm64' : 'xtensa');

    const now = new Date();

    const nodeResult = await this.prisma.esp32Node.upsert({
      where: { nodeId: dto.nodeId },
      create: {
        nodeId: dto.nodeId,
        nodeType,
        capabilities,
        architecture,
        firmwareVersion: dto.firmwareVersion,
        ip: ip!,
        logicalSegment,
        status: NodeStatus.ACTIVE,
        registeredAt: now,
        lastActivityAt: now,
        errorReason: null,
      },
      update: {
        nodeType,
        capabilities,
        architecture,
        firmwareVersion: dto.firmwareVersion,
        ip: ip!,
        logicalSegment,
        status: NodeStatus.ACTIVE,
        lastActivityAt: now,
        errorReason: null,
      },
    });

    this.eventsGateway?.emitNodeStatus({
      nodeId: nodeResult.nodeId,
      nodeType: nodeResult.nodeType,
      status: nodeResult.status,
      ip: nodeResult.ip,
      capabilities: nodeResult.capabilities,
      lastActivityAt:
        nodeResult.lastActivityAt instanceof Date
          ? nodeResult.lastActivityAt.toISOString()
          : now.toISOString(),
    });

    this.logger.log(
      `✓ Sonda '${nodeResult.nodeId}' (${nodeResult.nodeType} / ${nodeResult.architecture}) registrada exitosamente en segmento '${nodeResult.logicalSegment}'`,
    );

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

  /**
   * Procesamiento unificado de heartbeats multi-sonda (NG-Micro ESP32 y NG-Edge Orange Pi) - BE-03 / NE-74.
   * Valida estructura del payload contra el contrato de heartbeat, actualiza lastActivityAt y emite
   * eventos WebSocket unicamente cuando ocurre una transicion efectiva de estado.
   */
  async processHeartbeat(topic: string, payload: Uint8Array): Promise<void> {
    const parts = topic.split('/');
    const topicNodeId = parts.length >= 3 && parts[2] ? parts[2].trim() : null;

    let parsed: Record<string, unknown> = {};
    const text = Buffer.from(payload).toString('utf-8').trim();

    if (text) {
      try {
        const raw: unknown = JSON.parse(text);
        if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
          this.logger.warn(`Heartbeat descartado en topico '${topic}': el payload JSON no es un objeto valido`);
          return;
        }
        parsed = raw as Record<string, unknown>;
      } catch {
        this.logger.warn(`Heartbeat descartado en topico '${topic}': formato JSON malformado`);
        return;
      }
    }

    if (parsed.nodeId !== undefined) {
      if (typeof parsed.nodeId !== 'string' || !parsed.nodeId.trim()) {
        this.logger.warn(`Heartbeat descartado en topico '${topic}': campo nodeId invalido`);
        return;
      }
      if (topicNodeId && parsed.nodeId.trim() !== topicNodeId) {
        this.logger.warn(
          `Heartbeat rechazado: discrepancia entre nodeId del topico ('${topicNodeId}') y del payload ('${parsed.nodeId}')`,
        );
        return;
      }
    }

    const nodeId = (typeof parsed.nodeId === 'string' && parsed.nodeId.trim()) || topicNodeId;
    if (!nodeId) {
      this.logger.warn(`Heartbeat descartado: imposible determinar nodeId en topico '${topic}'`);
      return;
    }

    if (parsed.timestamp !== undefined) {
      const ts = parsed.timestamp;
      const validIso = typeof ts === 'string' && ts.trim().length > 0 && !Number.isNaN(Date.parse(ts));
      const validEpoch = typeof ts === 'number' && Number.isInteger(ts) && ts >= 0;
      if (!validIso && !validEpoch) {
        this.logger.warn(`Heartbeat descartado para sonda '${nodeId}': timestamp invalido`);
        return;
      }
    }

    if (
      parsed.metrics !== undefined &&
      (typeof parsed.metrics !== 'object' || parsed.metrics === null || Array.isArray(parsed.metrics))
    ) {
      this.logger.warn(`Heartbeat descartado para sonda '${nodeId}': bloque metrics malformado`);
      return;
    }

    const dto = plainToInstance(HeartbeatPayloadDto, {
      ...parsed,
      nodeId,
    });

    const validationErrors = validateSync(dto, {
      whitelist: false,
      forbidUnknownValues: false,
    });

    if (validationErrors.length > 0) {
      const details = validationErrors.map((err) => err.property).join(', ');
      this.logger.warn(`Heartbeat invalido descartado para sonda '${nodeId}': campos invalidos (${details})`);
      return;
    }

    const existing = await this.prisma.esp32Node.findUnique({ where: { nodeId } });
    if (!existing) {
      this.logger.warn(`Heartbeat ignorado: la sonda '${nodeId}' no se encuentra registrada en el inventario`);
      return;
    }

    const previousStatus = existing.status;
    let targetStatus: NodeStatus;
    let errorReason: string | null;

    const hasExplicitErrorReason =
      typeof dto.errorReason === 'string' && dto.errorReason.trim().length > 0;

    if (dto.status === NodeStatus.ERROR || hasExplicitErrorReason) {
      targetStatus = NodeStatus.ERROR;
      errorReason = hasExplicitErrorReason
        ? dto.errorReason!.trim()
        : existing.errorReason || 'Fallo reportado por la sonda';
    } else if (dto.status === NodeStatus.EXECUTING) {
      targetStatus = NodeStatus.EXECUTING;
      errorReason = null;
    } else if (dto.status === NodeStatus.INACTIVE) {
      targetStatus = NodeStatus.INACTIVE;
      errorReason = null;
    } else {
      targetStatus =
        !dto.status && existing.status === NodeStatus.EXECUTING
          ? NodeStatus.EXECUTING
          : NodeStatus.ACTIVE;
      errorReason = null;
    }

    const normalizedMetrics: Record<string, number> = {};
    const rawMetrics = dto.metrics;
    const freeHeapBytes = rawMetrics?.freeHeapBytes ?? dto.freeHeapBytes;
    const cpuUsagePercent = rawMetrics?.cpuUsagePercent ?? dto.cpuUsagePercent;
    const memoryUsedBytes = rawMetrics?.memoryUsedBytes ?? dto.memoryUsedBytes;
    const memoryTotalBytes = rawMetrics?.memoryTotalBytes ?? dto.memoryTotalBytes;
    const temperatureCelsius = rawMetrics?.temperatureCelsius ?? dto.temperatureCelsius;

    if (freeHeapBytes !== undefined) normalizedMetrics.freeHeapBytes = freeHeapBytes;
    if (cpuUsagePercent !== undefined) normalizedMetrics.cpuUsagePercent = cpuUsagePercent;
    if (memoryUsedBytes !== undefined) normalizedMetrics.memoryUsedBytes = memoryUsedBytes;
    if (memoryTotalBytes !== undefined) normalizedMetrics.memoryTotalBytes = memoryTotalBytes;
    if (temperatureCelsius !== undefined) normalizedMetrics.temperatureCelsius = temperatureCelsius;
    if (dto.uptimeMs !== undefined) normalizedMetrics.uptimeMs = dto.uptimeMs;

    const now = new Date();
    const updatedNode = await this.prisma.esp32Node.update({
      where: { nodeId },
      data: {
        lastActivityAt: now,
        status: targetStatus,
        errorReason,
        ...(typeof dto.firmwareVersion === 'string' ? { firmwareVersion: dto.firmwareVersion } : {}),
      },
    });

    const effectiveNode = updatedNode ?? {
      ...existing,
      status: targetStatus,
      lastActivityAt: now,
      errorReason,
    };

    const hasMetrics = Object.keys(normalizedMetrics).length > 0;
    const metricsSummary = hasMetrics ? ` | Metricas: ${JSON.stringify(normalizedMetrics)}` : '';
    this.logger.log(
      `💓 Heartbeat recibido de sonda '${nodeId}' (${effectiveNode.nodeType}) -> Estado: ${targetStatus}${metricsSummary}`,
    );

    const statusChanged = previousStatus !== targetStatus;
    const errorReasonChanged =
      targetStatus === NodeStatus.ERROR && existing.errorReason !== errorReason;

    if (statusChanged || errorReasonChanged) {
      this.logger.log(
        `🔄 Transicion de estado en sonda '${nodeId}' (${effectiveNode.nodeType}): ${previousStatus} -> ${targetStatus}`,
      );
      this.eventsGateway?.emitNodeStatus({
        nodeId,
        status: targetStatus,
        previousStatus,
        nodeType: effectiveNode.nodeType,
        capabilities: effectiveNode.capabilities,
        lastActivityAt: now.toISOString(),
        errorReason,
        ...(hasMetrics ? { metrics: normalizedMetrics } : {}),
      });
    }
  }

  async handleInactivityCron(): Promise<void> {
    await this.checkInactiveNodes();
  }

  /**
   * Evalua el umbral de inactividad (>15s por defecto) para sondas ESP32 y ORANGE_PI
   * en estado ACTIVE o EXECUTING, transicionandolas a INACTIVE y emitiendo eventos en tiempo real.
   */
  async checkInactiveNodes(customTimeoutMs?: number): Promise<number> {
    const timeoutMs =
      customTimeoutMs ??
      this.config.get('NODE_HEARTBEAT_TIMEOUT_MS', { infer: true }) ??
      15000;
    const threshold = new Date(Date.now() - timeoutMs);

    const staleNodes =
      (await this.prisma.esp32Node.findMany({
        where: {
           status: { in: [NodeStatus.ACTIVE, NodeStatus.EXECUTING] },
           lastActivityAt: { lt: threshold },
        },
      })) ?? [];

    const updated = await this.prisma.esp32Node.updateMany({
      where: {
        status: { in: [NodeStatus.ACTIVE, NodeStatus.EXECUTING] },
        lastActivityAt: { lt: threshold },
      },
      data: {
        status: NodeStatus.INACTIVE,
      },
    });

    const count = updated?.count ?? staleNodes.length;

    for (const node of staleNodes) {
      const lastActivityIso =
        node.lastActivityAt instanceof Date
          ? node.lastActivityAt.toISOString()
          : new Date(node.lastActivityAt).toISOString();

      this.logger.warn(
        `⚠️ Watchdog: Sonda '${node.nodeId}' (${node.nodeType}) marcada como INACTIVE tras superar ${timeoutMs}ms sin heartbeat (ultima actividad: ${lastActivityIso})`,
      );

      this.eventsGateway?.emitNodeStatus({
        nodeId: node.nodeId,
        status: NodeStatus.INACTIVE,
        previousStatus: node.status,
        nodeType: node.nodeType,
        capabilities: node.capabilities,
        lastActivityAt: lastActivityIso,
      });
    }

    if (count > 0) {
      this.logger.warn(`Sondas en transicion a INACTIVE por timeout: ${count}`);
    }

    return count;
  }
}
