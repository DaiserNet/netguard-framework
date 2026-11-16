import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  type OnModuleInit,
} from '@nestjs/common';
import { AuditEventsGateway } from '../../events/audit-events.gateway';
import { randomUUID } from 'node:crypto';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { PrismaService } from '../../../shared/infrastructure/persistence/prisma.service';
import { MESSAGE_SUBSCRIBER, type MessageSubscriberPort } from '../../../shared/application/ports/message-subscriber.port';
import {
  ExecutionStatus,
  NodeStatus,
  TestVector,
  type Prisma,
  type AuditEvidence,
  type TelemetryEvent,
} from '../../../generated/prisma/client';
import { EvaluationEngineService } from './evaluation-engine.service';
import { ObservedResult, TelemetryPayloadDto, TelemetryStatus } from './dto/telemetry-payload.dto';

export interface ProcessTelemetryResult {
  evidence: AuditEvidence;
  telemetry: TelemetryEvent;
  verdict: string;
  reason: string;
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
  }

  /**
   * Ingesta, validacion y evaluacion forense de telemetria TCP / Recon Edge (BE-05 / NE-37).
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

    const topicParts = topic.split('/');
    const topicNodeId = topicParts.length >= 3 ? topicParts[2] : null;
    if (topicNodeId && topicNodeId !== dto.nodeId) {
      throw new BadRequestException(`Incongruencia entre topico (${topicNodeId}) y payload (${dto.nodeId})`);
    }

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
    const isReconVector =
      execution.testCase.vector === TestVector.RECONNAISSANCE ||
      dto.vector === 'LIMITED_RECON' ||
      dto.vector === 'RECONNAISSANCE' ||
      dto.vector === 'TCP_PORT_CHECK';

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

    const effectiveVector =
      dto.vector ||
      (isDnsVector
        ? 'DNS_CHECK'
        : isTlsVector
          ? 'TLS_CHECK'
          : isReconVector
            ? 'LIMITED_RECON'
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

      return {
        evidence,
        telemetry,
        verdict: evaluation.verdict,
        reason: evaluation.reason,
      };
    });

    this.eventsGateway?.emitExecutionCompleted({
      executionId: execution.executionId,
      auditId: execution.testCase.auditId,
      testCaseId: execution.testCase.id,
      nodeId: dto.nodeId,
      targetId: execution.testCase.targetId,
      vector: effectiveVector,
      verdict: evaluation.verdict,
      reason: evaluation.reason,
      forensicNote: evaluation.forensicNote,
      diagnostic: evaluation.diagnostic,
      observedResult: observed,
      durationMs,
      evidenceId: txResult.evidence.telemetryId,
      telemetryId,
      metrics: dto.metrics ?? {},
      dnsDetails: dto.metrics?.dnsDetails ?? null,
      tlsDetails: dto.metrics?.tlsDetails ?? null,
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
        testCase: true,
        node: true,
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
}
