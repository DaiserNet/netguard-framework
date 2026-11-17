import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { PrismaService } from '../../shared/infrastructure/persistence/prisma.service';
import {
  Evaluation,
  ExecutionStatus,
  ExpectedResult,
  type NetworkAsset,
  type PcapEvidence,
  type Prisma,
  type TelemetryEvent,
} from '../../generated/prisma/client';
import type { AuditFinding, FindingsSummary, FindingSeverity } from './domain/finding.types';
import type {
  AuditDetailResponseDto,
  AuditMetricsDto,
  PcapEvidenceReferenceDto,
  TestCaseInAuditDto,
} from './dto/audit-detail-response.dto';
import type { AuditQueryDto } from './dto/audit-query.dto';
import type { AuditReportResponseDto, TargetPostureDto } from './dto/audit-report-response.dto';
import type { AuditSummaryResponseDto } from './dto/audit-summary-response.dto';

const CAMPAIGN_STATUSES = new Set([
  'COMPLIANT',
  'NON_COMPLIANT',
  'IN_PROGRESS',
  'NOT_STARTED',
  'EVALUATING',
]);

const EXECUTION_STATUSES = new Set<string>([
  ExecutionStatus.PENDING,
  ExecutionStatus.SENT,
  ExecutionStatus.RECEIVED,
  ExecutionStatus.RUNNING,
  ExecutionStatus.COMPLETED,
  ExecutionStatus.ERROR,
]);

export interface ParsedTelemetryDetails {
  vector?: string;
  diagnostic?: string | null;
  forensicNote?: string | null;
  portObservations?: unknown[];
  dnsDetails?: unknown;
  tlsDetails?: unknown;
  metrics?: {
    pcapEvidence?: unknown;
    [key: string]: unknown;
  };
  [key: string]: unknown;
}

export interface ExecutionTraceabilityShape {
  executionId: string;
  testCaseId: string;
  nodeId: string;
  status: string;
  evaluation: string | null;
  evaluatedAt: Date | null;
  sentAt?: Date | null;
  errorCode?: string | null;
  createdAt: Date;
  updatedAt?: Date;
  node?: {
    nodeId: string;
    nodeType: string;
    architecture: string | null;
    capabilities: string[];
    status: string;
    logicalSegment: string;
  } | null;
  telemetryEvents?: Array<Partial<TelemetryEvent>>;
  auditEvidence?: Array<{ durationMs: number | null; expectedResult?: string }>;
  pcapEvidences?: Array<Partial<PcapEvidence>>;
}

export interface TestCaseTraceabilityShape {
  id: string;
  auditId: string;
  sourceNodeId: string;
  targetId: string;
  protocol: string;
  port: number | null;
  vector: string;
  expectedResult: string;
  createdAt: Date;
}

@Injectable()
export class AuditsService {
  private readonly logger = new Logger(AuditsService.name);

  constructor(private readonly prisma: PrismaService) {}

  async findAll(query?: AuditQueryDto): Promise<AuditSummaryResponseDto[]> {
    const effectiveNodeId = query?.nodeId?.trim() || query?.sourceNodeId?.trim();
    const effectiveVerdict =
      query?.verdict ||
      query?.result ||
      (query?.evaluation && query.evaluation !== 'ALL' ? query.evaluation : undefined);
    const normalizedStatus = query?.status?.trim().toUpperCase();
    const executionStatusFilter =
      normalizedStatus && EXECUTION_STATUSES.has(normalizedStatus) ? normalizedStatus : undefined;
    const campaignStatusFilter =
      normalizedStatus && CAMPAIGN_STATUSES.has(normalizedStatus) ? normalizedStatus : undefined;

    const cases = await this.prisma.testCase.findMany({
      where: {
        ...(query?.auditId ? { auditId: query.auditId.trim() } : {}),
        ...(query?.sourceNodeId ? { sourceNodeId: query.sourceNodeId.trim() } : {}),
        ...(query?.targetId ? { targetId: query.targetId.trim() } : {}),
      },
      include: {
        executions: {
          orderBy: { createdAt: 'desc' },
          include: {
            node: true,
            telemetryEvents: true,
            pcapEvidences: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    if (cases.length === 0) return [];

    const hasExecutionFilter = Boolean(
      query?.nodeType ||
        query?.nodeId ||
        query?.vector ||
        effectiveVerdict ||
        executionStatusFilter ||
        query?.from ||
        query?.to,
    );

    const fromDate = query?.from ? new Date(query.from) : null;
    const toDate = query?.to ? new Date(query.to) : null;
    const validFrom = fromDate && !Number.isNaN(fromDate.getTime()) ? fromDate : null;
    const validTo = toDate && !Number.isNaN(toDate.getTime()) ? toDate : null;

    const auditMap = new Map<string, typeof cases>();
    for (const c of cases) {
      const list = auditMap.get(c.auditId) ?? [];
      list.push(c);
      auditMap.set(c.auditId, list);
    }

    const summaries: AuditSummaryResponseDto[] = [];

    for (const [auditId, auditCases] of auditMap.entries()) {
      const filteredCases: typeof cases = [];
      const matchingExecutions: ExecutionTraceabilityShape[] = [];

      for (const c of auditCases) {
        const execList = (c.executions ?? []) as unknown as ExecutionTraceabilityShape[];
        if (!hasExecutionFilter) {
          filteredCases.push(c);
          matchingExecutions.push(...execList);
          continue;
        }

        const matchedExecs = execList.filter((ex) => {
          if (query?.nodeType && ex.node?.nodeType !== query.nodeType) {
            return false;
          }
          if (
            effectiveNodeId &&
            ex.nodeId !== effectiveNodeId &&
            c.sourceNodeId !== effectiveNodeId
          ) {
            return false;
          }
          if (effectiveVerdict && ex.evaluation !== effectiveVerdict) {
            return false;
          }
          if (executionStatusFilter && ex.status !== executionStatusFilter) {
            return false;
          }
          if (query?.vector && !this.matchesVectorFilter(query.vector, c, ex)) {
            return false;
          }
          if (validFrom && ex.createdAt < validFrom) {
            return false;
          }
          if (validTo && ex.createdAt > validTo) {
            return false;
          }
          return true;
        });

        const canMatchWithoutExecution =
          execList.length === 0 &&
          !query?.nodeType &&
          !effectiveVerdict &&
          !executionStatusFilter &&
          (!effectiveNodeId || c.sourceNodeId === effectiveNodeId) &&
          (!query?.vector || this.matchesVectorFilter(query.vector, c, undefined));

        if (matchedExecs.length > 0 || canMatchWithoutExecution) {
          filteredCases.push(c);
          matchingExecutions.push(...matchedExecs);
        }
      }

      if (hasExecutionFilter && filteredCases.length === 0) {
        continue;
      }

      let pass = 0;
      let fail = 0;
      let error = 0;
      let pending = 0;
      let latestExecDate: Date | null = null;
      const nodeTypeSet = new Set<string>();
      const vectorSet = new Set<string>();
      let pcapEvidenceCount = 0;

      for (const c of filteredCases) {
        vectorSet.add(this.resolveEffectiveVector(c, undefined));
      }

      for (const ex of matchingExecutions) {
        if (ex.evaluation === Evaluation.PASS) pass++;
        else if (ex.evaluation === Evaluation.FAIL) fail++;
        else if (ex.evaluation === Evaluation.ERROR) error++;

        if (
          ex.status === ExecutionStatus.PENDING ||
          ex.status === ExecutionStatus.SENT ||
          ex.status === ExecutionStatus.RECEIVED ||
          ex.status === ExecutionStatus.RUNNING
        ) {
          pending++;
        }

        if (!latestExecDate || ex.createdAt > latestExecDate) {
          latestExecDate = ex.createdAt;
        }

        if (ex.node?.nodeType) {
          nodeTypeSet.add(ex.node.nodeType);
        }

        const parentCase = filteredCases.find((fc) => fc.id === ex.testCaseId);
        vectorSet.add(this.resolveEffectiveVector(parentCase, ex));
        pcapEvidenceCount += ex.pcapEvidences?.length ?? 0;
      }

      const evaluatedCount = pass + fail;
      const complianceRate = evaluatedCount > 0 ? Number(((pass / evaluatedCount) * 100).toFixed(1)) : 0;

      let status: AuditSummaryResponseDto['status'];
      if (pending > 0) {
        status = 'IN_PROGRESS';
      } else if (matchingExecutions.length === 0) {
        status = 'NOT_STARTED';
      } else if (fail > 0) {
        status = 'NON_COMPLIANT';
      } else if (fail === 0 && pass > 0) {
        status = 'COMPLIANT';
      } else {
        status = 'EVALUATING';
      }

      if (campaignStatusFilter && status !== campaignStatusFilter) {
        continue;
      }

      const sourceNodes = [...new Set(filteredCases.map((c) => c.sourceNodeId))];
      const targets = [...new Set(filteredCases.map((c) => c.targetId))];
      const earliestCase = filteredCases.reduce(
        (prev, curr) => (curr.createdAt < prev ? curr.createdAt : prev),
        filteredCases[0].createdAt,
      );

      summaries.push({
        auditId,
        totalCases: filteredCases.length,
        totalExecutions: matchingExecutions.length,
        summary: { pass, fail, error, pending },
        complianceRate,
        status,
        sourceNodes,
        nodeTypes: [...nodeTypeSet],
        vectors: [...vectorSet],
        pcapEvidenceCount,
        targets,
        createdAt: earliestCase.toISOString(),
        lastExecutionAt: latestExecDate ? latestExecDate.toISOString() : null,
      });
    }

    return summaries.sort((a, b) => {
      const timeA = a.lastExecutionAt ? new Date(a.lastExecutionAt).getTime() : new Date(a.createdAt).getTime();
      const timeB = b.lastExecutionAt ? new Date(b.lastExecutionAt).getTime() : new Date(b.createdAt).getTime();
      return timeB - timeA;
    });
  }

  async findByAuditId(auditId: string): Promise<AuditDetailResponseDto> {
    const trimmedAuditId = auditId.trim();

    const cases = await this.prisma.testCase.findMany({
      where: { auditId: trimmedAuditId },
      include: {
        executions: {
          orderBy: { createdAt: 'desc' },
          include: {
            node: true,
            telemetryEvents: true,
            auditEvidence: true,
            pcapEvidences: true,
          },
        },
      },
      orderBy: { createdAt: 'asc' },
    });

    if (cases.length === 0) {
      throw new NotFoundException(`Campana de auditoria con identificador '${trimmedAuditId}' no encontrada`);
    }

    const targetIds = [...new Set(cases.map((c) => c.targetId))];
    const assets = await this.prisma.networkAsset.findMany({
      where: { id: { in: targetIds } },
    });
    const assetMap = new Map(assets.map((a) => [a.id, a]));

    const allExecutions = cases.flatMap(
      (c) => (c.executions ?? []) as unknown as ExecutionTraceabilityShape[],
    );

    let pass = 0;
    let fail = 0;
    let error = 0;
    let pending = 0;
    let latestExecDate: Date | null = null;
    const rtts: number[] = [];
    const nodeTypeSet = new Set<string>();
    const vectorSet = new Set<string>();
    let pcapEvidenceCount = 0;

    for (const c of cases) {
      vectorSet.add(this.resolveEffectiveVector(c, undefined));
    }

    for (const ex of allExecutions) {
      if (ex.evaluation === Evaluation.PASS) pass++;
      else if (ex.evaluation === Evaluation.FAIL) fail++;
      else if (ex.evaluation === Evaluation.ERROR) error++;

      if (
        ex.status === ExecutionStatus.PENDING ||
        ex.status === ExecutionStatus.SENT ||
        ex.status === ExecutionStatus.RECEIVED ||
        ex.status === ExecutionStatus.RUNNING
      ) {
        pending++;
      }

      if (!latestExecDate || ex.createdAt > latestExecDate) {
        latestExecDate = ex.createdAt;
      }

      if (ex.node?.nodeType) {
        nodeTypeSet.add(ex.node.nodeType);
      }

      const parentCase = cases.find((fc) => fc.id === ex.testCaseId);
      vectorSet.add(this.resolveEffectiveVector(parentCase, ex));
      pcapEvidenceCount += ex.pcapEvidences?.length ?? 0;

      for (const ev of ex.auditEvidence ?? []) {
        if (typeof ev.durationMs === 'number') {
          rtts.push(ev.durationMs);
        }
      }
    }

    const evaluatedCount = pass + fail;
    const complianceRate = evaluatedCount > 0 ? Number(((pass / evaluatedCount) * 100).toFixed(1)) : 0;

    let status: AuditSummaryResponseDto['status'];
    if (pending > 0) status = 'IN_PROGRESS';
    else if (allExecutions.length === 0) status = 'NOT_STARTED';
    else if (fail > 0) status = 'NON_COMPLIANT';
    else if (fail === 0 && pass > 0) status = 'COMPLIANT';
    else status = 'EVALUATING';

    const sourceNodes = [...new Set(cases.map((c) => c.sourceNodeId))];
    const targets = [...new Set(cases.map((c) => c.targetId))];
    const earliestCase = cases[0].createdAt;

    const campaignSummary: AuditSummaryResponseDto = {
      auditId: trimmedAuditId,
      totalCases: cases.length,
      totalExecutions: allExecutions.length,
      summary: { pass, fail, error, pending },
      complianceRate,
      status,
      sourceNodes,
      nodeTypes: [...nodeTypeSet],
      vectors: [...vectorSet],
      pcapEvidenceCount,
      targets,
      createdAt: earliestCase.toISOString(),
      lastExecutionAt: latestExecDate ? latestExecDate.toISOString() : null,
    };

    const metrics: AuditMetricsDto = {
      averageRttMs: rtts.length > 0 ? Math.round(rtts.reduce((a, b) => a + b, 0) / rtts.length) : null,
      minRttMs: rtts.length > 0 ? Math.min(...rtts) : null,
      maxRttMs: rtts.length > 0 ? Math.max(...rtts) : null,
      totalDurationMs: rtts.reduce((a, b) => a + b, 0),
    };

    const findings = this.extractFindings(trimmedAuditId, cases, assetMap);
    const findingsSummary = this.summarizeFindings(findings);

    const casesDto: TestCaseInAuditDto[] = cases.map((c) => {
      const asset = assetMap.get(c.targetId);
      const latest = (c.executions?.[0] as unknown as ExecutionTraceabilityShape | undefined) ?? null;
      const latestTelemetry = latest?.telemetryEvents?.[0];
      const parsedDetails = this.parseTelemetryDetails(latestTelemetry?.details);
      const effectiveVector = this.resolveEffectiveVector(c, latest ?? undefined);

      return {
        id: c.id,
        sourceNodeId: c.sourceNodeId,
        targetId: c.targetId,
        targetName: asset?.name,
        targetIp: asset?.ip ?? null,
        protocol: c.protocol,
        port: c.port,
        vector: effectiveVector,
        expectedResult: c.expectedResult,
        latestExecution: latest
          ? {
              executionId: latest.executionId,
              nodeId: latest.nodeId,
              nodeType: latest.node?.nodeType,
              architecture: latest.node?.architecture ?? null,
              capabilities: latest.node?.capabilities ?? [],
              vector: effectiveVector,
              status: latest.status,
              evaluation: latest.evaluation,
              observedResult: latestTelemetry?.observedResult ?? null,
              diagnostic: parsedDetails?.diagnostic ?? null,
              forensicNote: parsedDetails?.forensicNote ?? null,
              portObservations: parsedDetails?.portObservations ?? [],
              dnsDetails: parsedDetails?.dnsDetails ?? null,
              tlsDetails: parsedDetails?.tlsDetails ?? null,
              pcapEvidences: this.mapPcapReferences(latest.pcapEvidences),
              evaluatedAt: latest.evaluatedAt ? latest.evaluatedAt.toISOString() : null,
              durationMs:
                latest.auditEvidence?.[0]?.durationMs ?? latestTelemetry?.durationMs ?? null,
            }
          : null,
      };
    });

    return {
      campaign: campaignSummary,
      metrics,
      findingsSummary,
      findings,
      cases: casesDto,
    };
  }

  async generateReport(auditId: string): Promise<AuditReportResponseDto> {
    const detail = await this.findByAuditId(auditId);
    const { campaign, findings, findingsSummary } = detail;

    // 1. Calculo de Calificacion de Postura (Posture Grade)
    const rate = campaign.complianceRate;
    let postureGrade = 'F (Critico - Multiples Brechas de Seguridad Detectadas)';
    if (rate >= 90) postureGrade = 'A (Excelente - Postura de Seguridad Robusta)';
    else if (rate >= 75) postureGrade = 'B (Aceptable - Observaciones Menores)';
    else if (rate >= 50) postureGrade = 'C (Deficiente - Riesgos de Seguridad Moderados)';

    // 2. Nivel de Riesgo Global
    let riskLevel: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL' = 'LOW';
    if (findingsSummary.critical > 0) riskLevel = 'CRITICAL';
    else if (findingsSummary.high > 0) riskLevel = 'HIGH';
    else if (findingsSummary.medium > 0) riskLevel = 'MEDIUM';

    // 3. Matriz por Activo Destino
    const targetMap = new Map<string, { total: number; pass: number; fail: number; name?: string; ip: string | null }>();
    for (const c of detail.cases) {
      const entry = targetMap.get(c.targetId) ?? {
        total: 0,
        pass: 0,
        fail: 0,
        name: c.targetName,
        ip: c.targetIp,
      };
      if (c.latestExecution) {
        entry.total++;
        if (c.latestExecution.evaluation === 'PASS') entry.pass++;
        if (c.latestExecution.evaluation === 'FAIL') entry.fail++;
      }
      targetMap.set(c.targetId, entry);
    }

    const targetMatrix: TargetPostureDto[] = Array.from(targetMap.entries()).map(([targetId, stat]) => ({
      targetId,
      targetName: stat.name,
      targetIp: stat.ip,
      totalTests: stat.total,
      passed: stat.pass,
      failed: stat.fail,
      complianceRate: stat.total > 0 ? Number(((stat.pass / stat.total) * 100).toFixed(1)) : 0,
    }));

    // 4. Cadena Criptografica Inmutable (SHA-256 Checksum de Evidencias)
    const evidences = await this.prisma.auditEvidence.findMany({
      where: { auditId: auditId.trim() },
      orderBy: { telemetryId: 'asc' },
    });

    const hashInput = evidences
      .map((e) => `${e.telemetryId}:${e.executionId}:${e.testCaseId}:${e.protocol}:${e.port}:${e.expectedResult}:${e.durationMs}`)
      .join('|');

    const immutableEvidenceHash = createHash('sha256')
      .update(hashInput || `netguard-audit-${auditId.trim()}-initial`)
      .digest('hex');

    // 5. Recomendaciones Prioritarias
    const recommendations: string[] = [];
    if (findingsSummary.critical > 0) {
      recommendations.push(
        'URGENTE: Aislar inmediatamente los puertos administrativos (SSH/RDP) y bases de datos expuestos en segmentos restringidos.',
      );
    }
    if (findingsSummary.high > 0) {
      recommendations.push(
        'Revisar las listas de control de acceso (ACLs) y reglas de cortafuegos en los switches y routers del laboratorio.',
      );
      recommendations.push(
        'Deshabilitar protocolos en texto claro detectados (HTTP/Telnet) y migrar a cifrado TLS/HTTPS.',
      );
    }
    if (findingsSummary.medium > 0) {
      recommendations.push(
        'Verificar el estado de operacion de servicios declarados pero inalcanzables para restaurar su disponibilidad.',
      );
    }
    if (recommendations.length === 0) {
      recommendations.push(
        'Mantener la postura actual de segmentacion y programar auditorias periodicas automatizadas con las sondas ESP32 y Orange Pi.',
      );
    }

    return {
      metadata: {
        auditId: auditId.trim(),
        generatedAt: new Date().toISOString(),
        framework: 'NetGuard-ESP Security Audit Framework v1.0.0',
        laboratory: 'Laboratorio de Redes - Universidad Autonoma de Aguascalientes',
        evaluatorEngine: 'Deterministic Policy Evaluation Engine (Clean Architecture)',
      },
      executiveSummary: {
        postureGrade,
        compliancePercentage: campaign.complianceRate,
        overallVerdict: campaign.status === 'COMPLIANT' ? 'COMPLIANT' : 'NON_COMPLIANT',
        riskLevel,
        totalCases: campaign.totalCases,
        totalExecutions: campaign.totalExecutions,
        passCount: campaign.summary.pass,
        failCount: campaign.summary.fail,
        errorCount: campaign.summary.error,
        totalProbesUsed: campaign.sourceNodes.length,
      },
      findingsSummary,
      targetMatrix,
      detailedFindings: findings,
      immutableEvidenceHash,
      recommendations,
    };
  }

  /**
   * Historial cronologico avanzado con filtros multicriterio (BE-08 / HU-042).
   * Soporta invocacion heredada con string (auditId) o mediante AuditQueryDto completo.
   */
  async getHistory(queryOrAuditId?: string | AuditQueryDto) {
    const query: AuditQueryDto =
      typeof queryOrAuditId === 'string'
        ? { auditId: queryOrAuditId }
        : (queryOrAuditId ?? {});

    const trimmedAuditId = query.auditId?.trim();
    const effectiveNodeId = query.nodeId?.trim() || query.sourceNodeId?.trim();
    const targetId = query.targetId?.trim();
    const effectiveVerdict =
      query.verdict ||
      query.result ||
      (query.evaluation && query.evaluation !== 'ALL' ? query.evaluation : undefined);
    const normalizedStatus = query.status?.trim().toUpperCase();
    const execStatusFilter =
      normalizedStatus && EXECUTION_STATUSES.has(normalizedStatus)
        ? (normalizedStatus as ExecutionStatus)
        : undefined;

    const testCaseWhere: Prisma.TestCaseWhereInput = {};
    if (trimmedAuditId) testCaseWhere.auditId = trimmedAuditId;
    if (targetId) testCaseWhere.targetId = targetId;

    const createdAtWhere: Prisma.DateTimeFilter = {};
    if (query.from) {
      const fromDate = new Date(query.from);
      if (!Number.isNaN(fromDate.getTime())) createdAtWhere.gte = fromDate;
    }
    if (query.to) {
      const toDate = new Date(query.to);
      if (!Number.isNaN(toDate.getTime())) createdAtWhere.lte = toDate;
    }

    const where: Prisma.TestExecutionWhereInput = {
      ...(Object.keys(testCaseWhere).length > 0 ? { testCase: testCaseWhere } : {}),
      ...(effectiveNodeId ? { nodeId: effectiveNodeId } : {}),
      ...(query.nodeType ? { node: { nodeType: query.nodeType } } : {}),
      ...(execStatusFilter ? { status: execStatusFilter } : {}),
      ...(effectiveVerdict ? { evaluation: effectiveVerdict } : {}),
      ...(Object.keys(createdAtWhere).length > 0 ? { createdAt: createdAtWhere } : {}),
    };

    const hasAnyWhereClause = Object.keys(where).length > 0;
    const takeLimit = query.limit ?? query.pageSize ?? 50;
    const fetchTake = query.vector ? Math.max(takeLimit, 200) : takeLimit;

    const rows = await this.prisma.testExecution.findMany({
      where: hasAnyWhereClause ? where : undefined,
      include: {
        testCase: true,
        auditEvidence: true,
        node: true,
        telemetryEvents: true,
        pcapEvidences: true,
      },
      orderBy: { createdAt: 'desc' },
      take: fetchTake,
    });

    const filteredRows = query.vector
      ? rows
          .filter((ex) => {
            const typedEx = ex as unknown as ExecutionTraceabilityShape & {
              testCase?: TestCaseTraceabilityShape;
            };
            return this.matchesVectorFilter(query.vector!, typedEx.testCase, typedEx);
          })
          .slice(0, takeLimit)
      : rows;

    return filteredRows.map((ex) => {
      const typedEx = ex as unknown as ExecutionTraceabilityShape & {
        testCase?: TestCaseTraceabilityShape;
      };
      return this.enrichExecutionRecord(typedEx);
    });
  }

  async findExecutionById(executionId: string) {
    const execution = await this.prisma.testExecution.findUnique({
      where: { executionId: executionId.trim() },
      include: {
        testCase: true,
        auditEvidence: true,
        node: true,
        telemetryEvents: true,
        pcapEvidences: true,
      },
    });

    if (!execution) {
      throw new NotFoundException(`Ejecucion con ID '${executionId}' no encontrada`);
    }

    const typedEx = execution as unknown as ExecutionTraceabilityShape & {
      testCase?: TestCaseTraceabilityShape;
    };
    return this.enrichExecutionRecord(typedEx);
  }

  private enrichExecutionRecord(
    ex: ExecutionTraceabilityShape & { testCase?: TestCaseTraceabilityShape },
  ) {
    const telemetry = ex.telemetryEvents?.[0];
    const parsedDetails = this.parseTelemetryDetails(telemetry?.details);
    const effectiveVector = this.resolveEffectiveVector(ex.testCase, ex);
    const pcapReferences = this.mapPcapReferences(ex.pcapEvidences);

    return {
      ...ex,
      vector: effectiveVector,
      verdict: ex.evaluation ?? null,
      nodeMetadata: ex.node
        ? {
            nodeId: ex.node.nodeId,
            nodeType: ex.node.nodeType,
            architecture: ex.node.architecture,
            capabilities: ex.node.capabilities,
            status: ex.node.status,
            logicalSegment: ex.node.logicalSegment,
          }
        : null,
      telemetrySummary: telemetry
        ? {
            telemetryId: telemetry.id ?? null,
            observedResult: telemetry.observedResult ?? null,
            durationMs: telemetry.durationMs ?? ex.auditEvidence?.[0]?.durationMs ?? null,
            timestamp: telemetry.timestamp ? new Date(telemetry.timestamp).toISOString() : null,
            diagnostic: parsedDetails?.diagnostic ?? null,
            forensicNote: parsedDetails?.forensicNote ?? null,
            portObservations: parsedDetails?.portObservations ?? [],
            dnsDetails: parsedDetails?.dnsDetails ?? null,
            tlsDetails: parsedDetails?.tlsDetails ?? null,
          }
        : null,
      pcapEvidences: pcapReferences,
    };
  }

  private mapPcapReferences(
    pcapRows?: Array<Partial<PcapEvidence>>,
  ): PcapEvidenceReferenceDto[] {
    if (!Array.isArray(pcapRows) || pcapRows.length === 0) {
      return [];
    }

    return pcapRows
      .filter((row): row is PcapEvidence => typeof row.id === 'string')
      .map((row) => ({
        id: row.id,
        fileName: row.fileName,
        fileSizeBytes: row.fileSizeBytes,
        sha256Hash: row.sha256Hash,
        status: row.status,
        mimeType: row.mimeType,
        createdAt:
          row.createdAt instanceof Date
            ? row.createdAt.toISOString()
            : String(row.createdAt),
        downloadUrl: `/api/v1/evidence/pcap/${row.id}/download`,
      }));
  }

  private parseTelemetryDetails(rawDetails: unknown): ParsedTelemetryDetails | null {
    if (!rawDetails || typeof rawDetails !== 'object' || Array.isArray(rawDetails)) {
      return null;
    }
    return rawDetails as ParsedTelemetryDetails;
  }

  private resolveEffectiveVector(
    testCase?: Partial<TestCaseTraceabilityShape>,
    execution?: ExecutionTraceabilityShape,
  ): string {
    const telemetryDetails = this.parseTelemetryDetails(execution?.telemetryEvents?.[0]?.details);
    if (typeof telemetryDetails?.vector === 'string' && telemetryDetails.vector.trim()) {
      return telemetryDetails.vector.trim().toUpperCase();
    }
    if (
      (execution?.pcapEvidences && execution.pcapEvidences.length > 0) ||
      Boolean(telemetryDetails?.metrics?.pcapEvidence)
    ) {
      return 'PCAP';
    }
    if (testCase?.protocol?.toUpperCase() === 'DNS' || Boolean(telemetryDetails?.dnsDetails)) {
      return 'DNS_CHECK';
    }
    if (testCase?.protocol?.toUpperCase() === 'TLS' || Boolean(telemetryDetails?.tlsDetails)) {
      return 'TLS_CHECK';
    }
    const hasPortMetrics =
      (Array.isArray(telemetryDetails?.portObservations) && telemetryDetails.portObservations.length > 0) ||
      Array.isArray(telemetryDetails?.metrics?.openPorts) ||
      Array.isArray(telemetryDetails?.metrics?.closedPorts) ||
      Array.isArray(telemetryDetails?.metrics?.filteredPorts);
    if (hasPortMetrics && String(testCase?.vector || '').toUpperCase() === 'CONNECTIVITY') {
      return 'TCP_PORT_CHECK';
    }
    if (testCase?.vector) {
      return String(testCase.vector).toUpperCase();
    }
    return 'CONNECTIVITY';
  }

  private matchesVectorFilter(
    requestedVector: string,
    testCase?: Partial<TestCaseTraceabilityShape>,
    execution?: ExecutionTraceabilityShape,
  ): boolean {
    const filter = requestedVector.trim().toUpperCase();
    const effective = this.resolveEffectiveVector(testCase, execution);
    const baseVector = String(testCase?.vector || '').toUpperCase();
    const protocol = String(testCase?.protocol || '').toUpperCase();
    const telemetryDetails = this.parseTelemetryDetails(execution?.telemetryEvents?.[0]?.details);

    if (effective === filter || baseVector === filter) {
      return true;
    }

    switch (filter) {
      case 'TCP':
        return [
          'CONNECTIVITY',
          'TCP_CONNECT',
          'TCP_PORT_CHECK',
          'RECONNAISSANCE',
          'LIMITED_RECON',
        ].includes(effective);
      case 'TCP_CONNECT':
      case 'CONNECTIVITY':
        return (
          (effective === 'TCP_CONNECT' || effective === 'CONNECTIVITY' || baseVector === 'CONNECTIVITY') &&
          protocol !== 'DNS'
        );
      case 'TCP_PORT_CHECK':
        return effective === 'TCP_PORT_CHECK';
      case 'LIMITED_RECON':
      case 'RECONNAISSANCE':
        return (
          effective === 'LIMITED_RECON' ||
          effective === 'RECONNAISSANCE' ||
          baseVector === 'RECONNAISSANCE'
        );
      case 'DNS':
      case 'DNS_CHECK':
        return (
          effective === 'DNS_CHECK' ||
          protocol === 'DNS' ||
          Boolean(telemetryDetails?.dnsDetails)
        );
      case 'TLS':
      case 'TLS_CHECK':
      case 'TLS_AUDIT':
        return (
          effective === 'TLS_CHECK' ||
          effective === 'TLS_AUDIT' ||
          baseVector === 'TLS_AUDIT' ||
          protocol === 'TLS' ||
          Boolean(telemetryDetails?.tlsDetails)
        );
      case 'PCAP':
        return (
          effective === 'PCAP' ||
          (execution?.pcapEvidences?.length ?? 0) > 0 ||
          Boolean(telemetryDetails?.metrics?.pcapEvidence)
        );
      default:
        return false;
    }
  }

  private extractFindings(
    auditId: string,
    cases: Prisma.TestCaseGetPayload<{ include: { executions: { include: { auditEvidence: true; telemetryEvents: true } } } }>[],
    assetMap: Map<string, NetworkAsset>,
  ): AuditFinding[] {
    const findings: AuditFinding[] = [];

    for (const c of cases) {
      const asset = assetMap.get(c.targetId);

      for (const ex of c.executions) {
        const evidence = ex.auditEvidence[0];
        const telemetry = ex.telemetryEvents[0];
        const observed = telemetry?.observedResult ?? evidence?.expectedResult ?? 'UNKNOWN';

        if (ex.evaluation === Evaluation.FAIL) {
          let severity: FindingSeverity = 'HIGH';
          let title = `Violacion de Politica de Red en ${c.protocol}/${c.port ?? 'all'}`;
          let description = `El objetivo respondio con resultado '${observed}', contradiciendo la politica esperada '${c.expectedResult}'.`;
          let recommendation = 'Revisar la configuracion de aislamiento de VLAN y cortafuegos en el switch.';

          if (c.expectedResult === ExpectedResult.BLOCKED && observed === ExpectedResult.ALLOWED) {
            const isHighRiskPort = c.port === 22 || c.port === 23 || c.port === 3306 || c.port === 5432;
            severity = isHighRiskPort ? 'CRITICAL' : 'HIGH';
            title = `Puerto Crítico Expuesto Indebidamente (${c.protocol}/${c.port})`;
            description = `La sonda fisica '${ex.nodeId}' logro establecer conexion con el puerto ${c.port} de '${asset?.name || c.targetId}', a pesar de que la directiva de seguridad requeria bloqueo estricto (BLOCKED).`;
            recommendation = `Aplicar filtro ACL en el gateway para descartar paquetes entrantes al puerto ${c.port} desde este segmento.`;
          } else if (c.expectedResult === ExpectedResult.ALLOWED && observed !== ExpectedResult.ALLOWED) {
            severity = 'MEDIUM';
            title = `Servicio Requerido No Disponible (${c.protocol}/${c.port})`;
            description = `La sonda fisica '${ex.nodeId}' no pudo alcanzar el puerto ${c.port} de '${asset?.name || c.targetId}' (${observed}).`;
            recommendation = `Comprobar que el servicio este levantado y que no existan bloqueos de red accidentales.`;
          }

          findings.push({
            findingId: `finding-${ex.executionId.slice(0, 8)}`,
            auditId,
            testCaseId: c.id,
            executionId: ex.executionId,
            targetId: c.targetId,
            targetName: asset?.name,
            targetIp: asset?.ip ?? null,
            port: c.port,
            protocol: c.protocol,
            vector: c.vector,
            expectedResult: c.expectedResult,
            observedResult: observed,
            verdict: 'FAIL',
            severity,
            title,
            description,
            recommendation,
            durationMs: evidence?.durationMs ?? telemetry?.durationMs ?? null,
            detectedAt: ex.evaluatedAt ? ex.evaluatedAt.toISOString() : ex.createdAt.toISOString(),
          });
        } else if (ex.evaluation === Evaluation.ERROR) {
          findings.push({
            findingId: `error-${ex.executionId.slice(0, 8)}`,
            auditId,
            testCaseId: c.id,
            executionId: ex.executionId,
            targetId: c.targetId,
            targetName: asset?.name,
            targetIp: asset?.ip ?? null,
            port: c.port,
            protocol: c.protocol,
            vector: c.vector,
            expectedResult: c.expectedResult,
            observedResult: observed,
            verdict: 'ERROR',
            severity: 'LOW',
            title: `Fallo Tecnico en Sonda Durante Ejecucion (${ex.errorCode || 'Timeout'})`,
            description: `La sonda '${ex.nodeId}' no pudo concluir la auditoria: ${ex.errorCode || 'Tiempo de espera agotado'}.`,
            recommendation: 'Verificar la alimentacion y conectividad de la sonda fisica.',
            durationMs: evidence?.durationMs ?? null,
            detectedAt: ex.createdAt.toISOString(),
          });
        } else if (ex.evaluation === Evaluation.PASS) {
          findings.push({
            findingId: `pass-${ex.executionId.slice(0, 8)}`,
            auditId,
            testCaseId: c.id,
            executionId: ex.executionId,
            targetId: c.targetId,
            targetName: asset?.name,
            targetIp: asset?.ip ?? null,
            port: c.port,
            protocol: c.protocol,
            vector: c.vector,
            expectedResult: c.expectedResult,
            observedResult: observed,
            verdict: 'PASS',
            severity: 'INFO',
            title: `Control de Acceso Conforme (${c.protocol}/${c.port ?? 'all'})`,
            description: `El estado observado ('${observed}') cumple con la directiva declarada ('${c.expectedResult}').`,
            recommendation: 'Mantener las reglas de contencion actuales.',
            durationMs: evidence?.durationMs ?? null,
            detectedAt: ex.evaluatedAt ? ex.evaluatedAt.toISOString() : ex.createdAt.toISOString(),
          });
        }
      }
    }

    return findings;
  }

  private summarizeFindings(findings: AuditFinding[]): FindingsSummary {
    let critical = 0;
    let high = 0;
    let medium = 0;
    let low = 0;
    let info = 0;

    for (const f of findings) {
      if (f.severity === 'CRITICAL') critical++;
      else if (f.severity === 'HIGH') high++;
      else if (f.severity === 'MEDIUM') medium++;
      else if (f.severity === 'LOW') low++;
      else if (f.severity === 'INFO') info++;
    }

    return {
      critical,
      high,
      medium,
      low,
      info,
      total: findings.length,
    };
  }
}
