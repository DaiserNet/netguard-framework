import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  type OnModuleInit,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import {
  Evaluation,
  ExecutionStatus,
  NodeStatus,
  TestVector,
  type AuditEvidence,
  type PcapEvidence,
  type Prisma,
  type TelemetryEvent,
} from '../../../generated/prisma/client';
import { MESSAGE_SUBSCRIBER, type MessageSubscriberPort } from '../../../shared/application/ports/message-subscriber.port';
import { PrismaService } from '../../../shared/infrastructure/persistence/prisma.service';
import { AuditEventsGateway, type PcapEvidenceGatewayRef } from '../../events/audit-events.gateway';
import { ExecutionProgressDto } from './dto/execution-progress.dto';
import { ObservedResult, TelemetryPayloadDto, TelemetryStatus } from './dto/telemetry-payload.dto';
import { EvaluationEngineService } from './evaluation-engine.service';

export interface ProcessTelemetryResult {
  evidence: AuditEvidence;
  telemetry: TelemetryEvent;
  verdict: string;
  reason: string;
  pcapEvidences?: PcapEvidenceGatewayRef[];
}

export interface ProcessExecutionProgressResult {
  executionId: string;
  nodeId: string;
  status: ExecutionStatus;
  updated: boolean;
}

@Injectable()
export class EvidenceService implements OnModuleInit {
  private readonly logger = new Logger(EvidenceService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly evaluator: EvaluationEngineService,
    @Inject(MESSAGE_SUBSCRIBER) private readonly subscriber: MessageSubscriberPort,
    @Optional() private readonly eventsGateway?: AuditEventsGateway,
  ) {}

  async onModuleInit(): Promise<void> {
    try {
      await this.subscriber.subscribe('netguard/nodes/+/telemetry', async (topic, payload) => {
        try {
          await this.processTelemetry(topic, payload);
        } catch (err) {
          this.logger.warn(`Error al procesar telemetria entrante: ${(err as Error).message}`);
        }
      });
      this.logger.log('Suscrito exitosamente al canal de telemetria: netguard/nodes/+/telemetry');
    } catch {
      this.logger.warn('No fue posible suscribir inmediatamente al canal de telemetria');
    }

    try {
      await this.subscriber.subscribe('netguard/nodes/+/result', async (topic, payload) => {
        try {
          await this.processExecutionProgress(topic, payload);
        } catch (err) {
          this.logger.warn(`Error al procesar progreso de ejecucion: ${(err as Error).message}`);
        }
      });
      this.logger.log('Suscrito exitosamente al canal de progreso: netguard/nodes/+/result');
    } catch {
      this.logger.warn('No fue posible suscribir inmediatamente al canal de progreso');
    }

    try {
      await this.subscriber.subscribe('netguard/nodes/+/error', async (topic, payload) => {
        try {
          await this.processExecutionError(topic, payload);
        } catch (err) {
          this.logger.warn(`Error al procesar notificacion de error de sonda: ${(err as Error).message}`);
        }
      });
      this.logger.log('Suscrito exitosamente al canal de errores: netguard/nodes/+/error');
    } catch {
      this.logger.warn('No fue posible suscribir inmediatamente al canal de errores');
    }
  }

  /**
   * Procesa acuses de ciclo de vida intermedios (RECEIVED -> RUNNING) emitidos por sondas
   * en `netguard/nodes/{nodeId}/result` manteniendo consistencia entre PostgreSQL y WebSocket (BE-08).
   */
  async processExecutionProgress(
    topic: string,
    rawPayload: Uint8Array,
  ): Promise<ProcessExecutionProgressResult | null> {
    const parsed = this.parseJsonPayload(rawPayload);
    if (!parsed) return null;

    const dto = plainToInstance(ExecutionProgressDto, parsed);
    const errors = await validate(dto);
    if (errors.length > 0) {
      const messages = errors.map((e) => Object.values(e.constraints || {})).flat().join(', ');
      throw new BadRequestException(`Validacion de progreso fallida: ${messages}`);
    }

    if (dto.status === 'ERROR') {
      return this.processExecutionError(topic, rawPayload);
    }

    const nextStatus =
      dto.status === 'RUNNING' ? ExecutionStatus.RUNNING : ExecutionStatus.RECEIVED;

    this.assertTopicMatchesNodeId(topic, dto.nodeId);

    const execution = await this.prisma.testExecution.findUnique({
      where: { executionId: dto.executionId },
      include: {
        testCase: true,
        node: true,
      },
    });

    if (!execution) {
      throw new NotFoundException(`TestExecution con ID ${dto.executionId} no encontrado`);
    }

    if (execution.nodeId !== dto.nodeId) {
      throw new BadRequestException(
        `Sonda incongruente: ejecucion pertenece a ${execution.nodeId}, recibida de ${dto.nodeId}`,
      );
    }

    if (
      execution.status === ExecutionStatus.COMPLETED ||
      execution.status === ExecutionStatus.ERROR
    ) {
      return {
        executionId: execution.executionId,
        nodeId: dto.nodeId,
        status: execution.status,
        updated: false,
      };
    }

    if (
      (execution.status === ExecutionStatus.RUNNING && nextStatus === ExecutionStatus.RECEIVED) ||
      execution.status === nextStatus
    ) {
      return {
        executionId: execution.executionId,
        nodeId: dto.nodeId,
        status: execution.status,
        updated: false,
      };
    }

    const now = new Date();
    const parsedTimestamp =
      dto.timestamp !== undefined
        ? new Date(typeof dto.timestamp === 'number' ? dto.timestamp : dto.timestamp)
        : now;
    const occurredAt = Number.isNaN(parsedTimestamp.getTime()) ? now : parsedTimestamp;

    await this.prisma.$transaction(async (tx) => {
      await tx.testExecution.update({
        where: { executionId: execution.executionId },
        data: {
          status: nextStatus,
          updatedAt: now,
        },
      });

      await tx.esp32Node.update({
        where: { nodeId: dto.nodeId },
        data: {
          status: NodeStatus.EXECUTING,
          lastActivityAt: now,
        },
      });
    });

    const effectiveVector =
      dto.vector?.trim().toUpperCase() ||
      (execution.testCase.protocol === 'DNS' ? 'DNS_CHECK' : String(execution.testCase.vector));

    this.logger.log(
      `Progreso de ejecucion '${execution.executionId}' (${dto.nodeId}): ${execution.status} -> ${nextStatus}`,
    );

    this.eventsGateway?.emitExecutionLifecycle?.({
      executionId: execution.executionId,
      auditId: execution.testCase.auditId,
      testCaseId: execution.testCase.id,
      nodeId: dto.nodeId,
      nodeType: execution.node?.nodeType,
      sourceNodeId: execution.testCase.sourceNodeId,
      targetId: execution.testCase.targetId,
      vector: effectiveVector,
      status: nextStatus,
      verdict: null,
      expectedResult: execution.testCase.expectedResult,
      timestamp: occurredAt.toISOString(),
    });

    return {
      executionId: execution.executionId,
      nodeId: dto.nodeId,
      status: nextStatus,
      updated: true,
    };
  }

  /**
   * Procesa fallos asincronicos reportados por sondas en `netguard/nodes/{nodeId}/error` (BE-08).
   */
  async processExecutionError(
    topic: string,
    rawPayload: Uint8Array,
  ): Promise<ProcessExecutionProgressResult | null> {
    const parsed = this.parseJsonPayload(rawPayload);
    if (!parsed) return null;

    const dto = plainToInstance(ExecutionProgressDto, {
      ...parsed,
      status: 'ERROR',
    });
    const errors = await validate(dto);
    if (errors.length > 0) {
      const messages = errors.map((e) => Object.values(e.constraints || {})).flat().join(', ');
      throw new BadRequestException(`Validacion de error fallida: ${messages}`);
    }

    this.assertTopicMatchesNodeId(topic, dto.nodeId);

    const execution = await this.prisma.testExecution.findUnique({
      where: { executionId: dto.executionId },
      include: {
        testCase: true,
        node: true,
      },
    });

    if (!execution) {
      throw new NotFoundException(`TestExecution con ID ${dto.executionId} no encontrado`);
    }

    if (execution.nodeId !== dto.nodeId) {
      throw new BadRequestException(
        `Sonda incongruente: ejecucion pertenece a ${execution.nodeId}, recibida de ${dto.nodeId}`,
      );
    }

    if (
      execution.status === ExecutionStatus.COMPLETED ||
      execution.status === ExecutionStatus.ERROR
    ) {
      return {
        executionId: execution.executionId,
        nodeId: dto.nodeId,
        status: execution.status,
        updated: false,
      };
    }

    const now = new Date();
    const errorCode =
      dto.errorCode?.trim() ||
      dto.error?.trim() ||
      dto.errorReason?.trim() ||
      'PROBE_EXECUTION_ERROR';

    await this.prisma.$transaction(async (tx) => {
      await tx.testExecution.update({
        where: { executionId: execution.executionId },
        data: {
          status: ExecutionStatus.ERROR,
          evaluation: Evaluation.ERROR,
          evaluatedAt: now,
          errorCode: errorCode.slice(0, 100),
          updatedAt: now,
        },
      });

      await tx.esp32Node.update({
        where: { nodeId: dto.nodeId },
        data: {
          status: NodeStatus.ACTIVE,
          lastActivityAt: now,
          errorReason: (dto.errorReason || dto.error || errorCode).slice(0, 255),
        },
      });
    });

    const effectiveVector =
      dto.vector?.trim().toUpperCase() ||
      (execution.testCase.protocol === 'DNS' ? 'DNS_CHECK' : String(execution.testCase.vector));

    this.logger.warn(
      `Error tecnico en ejecucion '${execution.executionId}' (${dto.nodeId}): ${errorCode}`,
    );

    this.eventsGateway?.emitExecutionLifecycle?.({
      executionId: execution.executionId,
      auditId: execution.testCase.auditId,
      testCaseId: execution.testCase.id,
      nodeId: dto.nodeId,
      nodeType: execution.node?.nodeType,
      sourceNodeId: execution.testCase.sourceNodeId,
      targetId: execution.testCase.targetId,
      vector: effectiveVector,
      status: ExecutionStatus.ERROR,
      verdict: 'ERROR',
      expectedResult: execution.testCase.expectedResult,
      errorCode,
      timestamp: now.toISOString(),
    });

    return {
      executionId: execution.executionId,
      nodeId: dto.nodeId,
      status: ExecutionStatus.ERROR,
      updated: true,
    };
  }

  /**
   * Ingesta, validacion y evaluacion forense de telemetria TCP / Recon / DNS / TLS / PCAP (BE-05 / BE-06 / BE-08).
   */
  async processTelemetry(topic: string, rawPayload: Uint8Array): Promise<ProcessTelemetryResult | null> {
    const rawString = Buffer.from(rawPayload).toString('utf-8').trim();
    if (!rawString) {
      throw new BadRequestException('Payload de telemetria vacio');
    }

    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(rawString) as Record<string, unknown>;
    } catch {
      throw new BadRequestException('Formato JSON invalido en telemetria');
    }

    const dto = plainToInstance(TelemetryPayloadDto, parsed);
    const errors = await validate(dto);
    if (errors.length > 0) {
      const messages = errors.map((e) => Object.values(e.constraints || {})).flat().join(', ');
      throw new BadRequestException(`Validacion DTO fallida: ${messages}`);
    }

    this.assertTopicMatchesNodeId(topic, dto.nodeId);

    const execution = await this.prisma.testExecution.findUnique({
      where: { executionId: dto.executionId },
      include: {
        testCase: true,
        node: true,
      },
    });

    if (!execution) {
      throw new NotFoundException(`TestExecution con ID ${dto.executionId} no encontrado`);
    }

    if (execution.nodeId !== dto.nodeId) {
      throw new BadRequestException(
        `Sonda incongruente: ejecucion pertenece a ${execution.nodeId}, recibida de ${dto.nodeId}`,
      );
    }

    // Idempotencia: Si ya fue procesada, se devuelve la evidencia existente sin duplicar registros en BD
    if (execution.status === ExecutionStatus.COMPLETED || execution.status === ExecutionStatus.ERROR) {
      this.logger.warn(
        `Ejecucion ${dto.executionId} ya fue procesada (estado=${execution.status}); telemetria descartada para evitar sobreescritura`,
      );
      const existingEvidence = await this.prisma.auditEvidence.findFirst({
        where: { executionId: dto.executionId },
        include: { telemetry: true },
      });
      if (existingEvidence && existingEvidence.telemetry) {
        return {
          evidence: existingEvidence,
          telemetry: existingEvidence.telemetry,
          verdict: execution.evaluation || (execution.status === ExecutionStatus.ERROR ? 'ERROR' : 'PASS'),
          reason: 'Resultado previamente procesado (idempotente)',
        };
      }
      return null;
    }

    // Determinar si es un vector especializado
    const hasPortMetrics =
      Array.isArray(dto.metrics?.openPorts) ||
      Array.isArray(dto.metrics?.closedPorts) ||
      Array.isArray(dto.metrics?.filteredPorts) ||
      (dto.metrics?.portObservations?.length ?? 0) > 0;

    const isReconVector =
      execution.testCase.vector === TestVector.RECONNAISSANCE ||
      dto.vector === 'LIMITED_RECON' ||
      dto.vector === 'RECONNAISSANCE' ||
      dto.vector === 'TCP_PORT_CHECK' ||
      hasPortMetrics;

    const isDnsVector =
      dto.vector === 'DNS_CHECK' ||
      execution.testCase.protocol === 'DNS' ||
      Boolean(dto.metrics?.dnsDetails);

    const isTlsVector =
      dto.vector === 'TLS_CHECK' ||
      dto.vector === 'TLS_AUDIT' ||
      execution.testCase.vector === TestVector.TLS_AUDIT ||
      execution.testCase.protocol === 'TLS' ||
      Boolean(dto.metrics?.tlsDetails);

    const isPcapVector =
      dto.vector === 'PCAP' || Boolean(dto.metrics?.pcapEvidence);

    const effectiveVector =
      dto.vector ||
      (isPcapVector
        ? 'PCAP'
        : isDnsVector
          ? 'DNS_CHECK'
          : isTlsVector
            ? 'TLS_CHECK'
            : execution.testCase.vector === TestVector.RECONNAISSANCE
              ? 'LIMITED_RECON'
              : isReconVector
                ? 'TCP_PORT_CHECK'
                : String(execution.testCase.vector));

    // Determinar resultado observado (ALLOWED / BLOCKED / UNREACHABLE)
    let observed = dto.observedResult;

    if (!observed) {
      if (isReconVector) {
        const hasOpenPorts = Array.isArray(dto.metrics?.openPorts) && dto.metrics.openPorts.length > 0;
        observed = hasOpenPorts ? ObservedResult.ALLOWED : ObservedResult.BLOCKED;
      } else if (isDnsVector) {
        const rcode = (dto.metrics?.dnsDetails?.responseCode || '').toUpperCase();
        const hasResolvedIps =
          Array.isArray(dto.metrics?.dnsDetails?.resolvedIps) &&
          dto.metrics.dnsDetails.resolvedIps.length > 0;

        if (dto.status === TelemetryStatus.SUCCESS && (rcode === 'NOERROR' || !rcode) && hasResolvedIps) {
          observed = ObservedResult.ALLOWED;
        } else if (dto.status === TelemetryStatus.UNREACHABLE) {
          observed = ObservedResult.UNREACHABLE;
        } else {
          observed = ObservedResult.BLOCKED;
        }
      } else if (isTlsVector) {
        const tls = dto.metrics?.tlsDetails;
        const isHandshakeOk = tls?.handshakeSuccessful !== false && dto.status === TelemetryStatus.SUCCESS;
        const isCertValid = !tls?.validationError && tls?.certificateValid !== false;

        if (isHandshakeOk && isCertValid) {
          observed = ObservedResult.ALLOWED;
        } else if (dto.status === TelemetryStatus.UNREACHABLE) {
          observed = ObservedResult.UNREACHABLE;
        } else {
          observed = ObservedResult.BLOCKED;
        }
      } else {
        switch (dto.status) {
          case TelemetryStatus.SUCCESS:
            observed = ObservedResult.ALLOWED;
            break;
          case TelemetryStatus.REFUSED:
          case TelemetryStatus.TIMEOUT:
            observed = ObservedResult.BLOCKED;
            break;
          case TelemetryStatus.UNREACHABLE:
            observed = ObservedResult.UNREACHABLE;
            break;
          default:
            observed = ObservedResult.BLOCKED;
        }
      }
    }

    // Evaluacion de postura mediante el motor forense
    const evaluation = this.evaluator.evaluate(
      execution.testCase.expectedResult,
      observed,
      dto.status,
      dto.error,
      {
        vector: effectiveVector,
        targetIp: execution.testCase.targetId,
        port: execution.testCase.port,
        openPorts: dto.metrics?.openPorts,
        closedPorts: dto.metrics?.closedPorts,
        filteredPorts: dto.metrics?.filteredPorts,
        portObservations: dto.metrics?.portObservations,
        dnsDetails: dto.metrics?.dnsDetails,
        tlsDetails: dto.metrics?.tlsDetails,
        durationMs: dto.durationMs,
        rttMs: dto.metrics?.rttMs,
        rawDiagnostic: dto.metrics?.rawDiagnostic,
      },
    );

    const telemetryId = randomUUID();
    const durationMs = dto.durationMs ?? (typeof dto.metrics?.rttMs === 'number' ? dto.metrics.rttMs : null);
    const parsedDate = typeof dto.timestamp === 'number' ? new Date(dto.timestamp) : new Date(dto.timestamp);
    const timestamp = isNaN(parsedDate.getTime()) ? new Date() : parsedDate;
    const now = new Date();

    const detailsJson: Prisma.InputJsonValue = JSON.parse(
      JSON.stringify({
        status: dto.status,
        vector: effectiveVector,
        diagnostic: evaluation.diagnostic ?? null,
        forensicNote: evaluation.forensicNote ?? null,
        metrics: dto.metrics ?? {},
        portObservations: evaluation.portEvaluations ?? dto.metrics?.portObservations ?? [],
        dnsDetails: dto.metrics?.dnsDetails ?? null,
        tlsDetails: dto.metrics?.tlsDetails ?? null,
        error: dto.error ?? null,
        raw: parsed,
      }),
    ) as Prisma.InputJsonValue;

    const txResult = await this.prisma.$transaction(async (tx) => {
      const telemetry = await tx.telemetryEvent.create({
        data: {
          id: telemetryId,
          executionId: execution.executionId,
          auditId: execution.testCase.auditId,
          sourceNodeId: dto.nodeId,
          targetId: execution.testCase.targetId,
          vector: execution.testCase.vector,
          observedResult: observed,
          eventKey: `telemetry-${execution.executionId}`,
          durationMs,
          timestamp,
          receivedAt: now,
          details: detailsJson,
        },
      });

      const evidence = await tx.auditEvidence.create({
        data: {
          telemetryId,
          auditId: execution.testCase.auditId,
          executionId: execution.executionId,
          testCaseId: execution.testCase.id,
          nodeId: dto.nodeId,
          sourceNodeId: execution.testCase.sourceNodeId,
          targetId: execution.testCase.targetId,
          protocol: execution.testCase.protocol,
          port: execution.testCase.port,
          vector: execution.testCase.vector,
          expectedResult: execution.testCase.expectedResult,
          executionCreatedAt: execution.createdAt,
          sentAt: execution.sentAt,
          durationMs,
        },
      });

      await tx.testExecution.update({
        where: { executionId: execution.executionId },
        data: {
          status: evaluation.verdict === 'ERROR' ? ExecutionStatus.ERROR : ExecutionStatus.COMPLETED,
          evaluation: evaluation.verdict,
          evaluatedAt: now,
          evaluationTelemetryId: telemetryId,
          errorCode: evaluation.verdict === 'ERROR' ? (dto.error || evaluation.reason) : null,
          updatedAt: now,
        },
      });

      await tx.esp32Node.update({
        where: { nodeId: dto.nodeId },
        data: {
          status: NodeStatus.ACTIVE,
          lastActivityAt: now,
          errorReason: evaluation.verdict === 'ERROR' ? (dto.error || evaluation.reason) : null,
        },
      });

      const txWithPcap = tx as unknown as {
        pcapEvidence?: {
          findMany?: (args: {
            where: { executionId: string };
            orderBy: { createdAt: 'desc' };
          }) => Promise<PcapEvidence[]>;
        };
      };

      const linkedPcaps =
        typeof txWithPcap.pcapEvidence?.findMany === 'function'
          ? await txWithPcap.pcapEvidence.findMany({
              where: { executionId: execution.executionId },
              orderBy: { createdAt: 'desc' },
            })
          : [];

      const pcapEvidences: PcapEvidenceGatewayRef[] = linkedPcaps.map((p) => ({
        id: p.id,
        fileName: p.fileName,
        fileSizeBytes: p.fileSizeBytes,
        sha256Hash: p.sha256Hash,
        status: p.status,
        downloadUrl: `/api/v1/evidence/pcap/${p.id}/download`,
      }));

      return {
        evidence,
        telemetry,
        verdict: evaluation.verdict,
        reason: evaluation.reason,
        pcapEvidences,
      };
    });

    const finalStatus =
      evaluation.verdict === 'ERROR' ? ExecutionStatus.ERROR : ExecutionStatus.COMPLETED;

    this.eventsGateway?.emitExecutionCompleted({
      executionId: execution.executionId,
      auditId: execution.testCase.auditId,
      testCaseId: execution.testCase.id,
      nodeId: dto.nodeId,
      nodeType: execution.node?.nodeType,
      sourceNodeId: execution.testCase.sourceNodeId,
      targetId: execution.testCase.targetId,
      vector: effectiveVector,
      status: finalStatus,
      verdict: evaluation.verdict,
      reason: evaluation.reason,
      forensicNote: evaluation.forensicNote,
      diagnostic: evaluation.diagnostic,
      expectedResult: execution.testCase.expectedResult,
      observedResult: observed,
      durationMs,
      evidenceId: txResult.evidence.telemetryId,
      telemetryId,
      metrics: dto.metrics ?? {},
      dnsDetails: dto.metrics?.dnsDetails ?? null,
      tlsDetails: dto.metrics?.tlsDetails ?? null,
      pcapEvidences: txResult.pcapEvidences ?? [],
      timestamp: now.toISOString(),
    });

    return txResult;
  }

  async findByAuditId(auditId: string): Promise<AuditEvidence[]> {
    return this.prisma.auditEvidence.findMany({
      where: { auditId: auditId.trim() },
      include: {
        telemetry: true,
        execution: true,
        testCase: true,
        node: true,
      },
      orderBy: { executionCreatedAt: 'desc' },
    });
  }

  async findById(id: string): Promise<AuditEvidence> {
    const trimmed = id.trim();
    const evidence = await this.prisma.auditEvidence.findFirst({
      where: {
        OR: [{ telemetryId: trimmed }, { executionId: trimmed }],
      },
      include: {
        telemetry: true,
        execution: true,
        testCase: true,
        node: true,
      },
    });

    if (!evidence) {
      throw new NotFoundException(`Evidencia de auditoria con identificador ${id} no encontrada`);
    }

    return evidence;
  }

  async findByTestCaseId(testCaseId: string): Promise<AuditEvidence[]> {
    return this.prisma.auditEvidence.findMany({
      where: { testCaseId: testCaseId.trim() },
      include: {
        telemetry: true,
        execution: true,
        node: true,
        testCase: true,
      },
      orderBy: { executionCreatedAt: 'desc' },
    });
  }

  async findAll(auditId?: string): Promise<AuditEvidence[]> {
    return this.prisma.auditEvidence.findMany({
      where: auditId ? { auditId: auditId.trim() } : undefined,
      include: {
        telemetry: true,
        execution: true,
        testCase: true,
        node: true,
      },
      orderBy: { executionCreatedAt: 'desc' },
    });
  }

  private parseJsonPayload(rawPayload: Uint8Array): Record<string, unknown> | null {
    const rawString = Buffer.from(rawPayload).toString('utf-8').trim();
    if (!rawString) {
      throw new BadRequestException('Payload vacio en mensaje MQTT');
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(rawString);
    } catch {
      throw new BadRequestException('Formato JSON invalido en mensaje MQTT');
    }

    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new BadRequestException('El payload MQTT debe ser un objeto JSON valido');
    }

    return parsed as Record<string, unknown>;
  }

  private assertTopicMatchesNodeId(topic: string, payloadNodeId: string): void {
    const topicParts = topic.split('/');
    const topicNodeId = topicParts.length >= 3 ? topicParts[2] : null;
    if (topicNodeId && topicNodeId !== payloadNodeId) {
      throw new BadRequestException(
        `Incongruencia entre topico (${topicNodeId}) y payload (${payloadNodeId})`,
      );
    }
  }
}
