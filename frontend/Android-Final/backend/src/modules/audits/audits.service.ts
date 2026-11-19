import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { PrismaService } from '../../shared/infrastructure/persistence/prisma.service';
import { Evaluation, ExecutionStatus, ExpectedResult, type Prisma, type NetworkAsset } from '../../generated/prisma/client';
import type { AuditFinding, FindingsSummary, FindingSeverity } from './domain/finding.types';
import type { AuditSummaryResponseDto } from './dto/audit-summary-response.dto';
import type { AuditDetailResponseDto, AuditMetricsDto, TestCaseInAuditDto } from './dto/audit-detail-response.dto';
import type { AuditReportResponseDto, TargetPostureDto } from './dto/audit-report-response.dto';
import type { AuditQueryDto } from './dto/audit-query.dto';

@Injectable()
export class AuditsService {
  private readonly logger = new Logger(AuditsService.name);

  constructor(private readonly prisma: PrismaService) {}

  async findAll(query?: AuditQueryDto): Promise<AuditSummaryResponseDto[]> {
    const cases = await this.prisma.testCase.findMany({
      where: {
        ...(query?.sourceNodeId ? { sourceNodeId: query.sourceNodeId.trim() } : {}),
        ...(query?.targetId ? { targetId: query.targetId.trim() } : {}),
      },
      include: {
        executions: {
          orderBy: { createdAt: 'desc' },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    if (cases.length === 0) return [];

    // Agrupación por auditId
    const auditMap = new Map<string, typeof cases>();
    for (const c of cases) {
      const list = auditMap.get(c.auditId) ?? [];
      list.push(c);
      auditMap.set(c.auditId, list);
    }

    const summaries: AuditSummaryResponseDto[] = [];

    for (const [auditId, auditCases] of auditMap.entries()) {
      const allExecutions = auditCases.flatMap((c) => c.executions);

      let pass = 0;
      let fail = 0;
      let error = 0;
      let pending = 0;
      let latestExecDate: Date | null = null;

      for (const ex of allExecutions) {
        if (ex.evaluation === Evaluation.PASS) pass++;
        else if (ex.evaluation === Evaluation.FAIL) fail++;
        else if (ex.evaluation === Evaluation.ERROR) error++;

        if (
          ex.status === ExecutionStatus.PENDING ||
          ex.status === ExecutionStatus.SENT ||
          ex.status === ExecutionStatus.RUNNING
        ) {
          pending++;
        }

        if (!latestExecDate || ex.createdAt > latestExecDate) {
          latestExecDate = ex.createdAt;
        }
      }

      const evaluatedCount = pass + fail;
      const complianceRate = evaluatedCount > 0 ? Number(((pass / evaluatedCount) * 100).toFixed(1)) : 0;

      let status: AuditSummaryResponseDto['status'];
      if (pending > 0) {
        status = 'IN_PROGRESS';
      } else if (allExecutions.length === 0) {
        status = 'NOT_STARTED';
      } else if (fail > 0) {
        status = 'NON_COMPLIANT';
      } else if (fail === 0 && pass > 0) {
        status = 'COMPLIANT';
      } else {
        status = 'EVALUATING';
      }

      if (query?.status && status.toUpperCase() !== query.status.trim().toUpperCase()) {
        continue;
      }

      const sourceNodes = [...new Set(auditCases.map((c) => c.sourceNodeId))];
      const targets = [...new Set(auditCases.map((c) => c.targetId))];
      const earliestCase = auditCases.reduce(
        (prev, curr) => (curr.createdAt < prev ? curr.createdAt : prev),
        auditCases[0].createdAt,
      );

      summaries.push({
        auditId,
        totalCases: auditCases.length,
        totalExecutions: allExecutions.length,
        summary: { pass, fail, error, pending },
        complianceRate,
        status,
        sourceNodes,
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
            telemetryEvents: true,
            auditEvidence: true,
          },
        },
      },
      orderBy: { createdAt: 'asc' },
    });

    if (cases.length === 0) {
      throw new NotFoundException(`Campaña de auditoría con identificador '${trimmedAuditId}' no encontrada`);
    }

    const targetIds = [...new Set(cases.map((c) => c.targetId))];
    const assets = await this.prisma.networkAsset.findMany({
      where: { id: { in: targetIds } },
    });
    const assetMap = new Map(assets.map((a) => [a.id, a]));

    const allExecutions = cases.flatMap((c) => c.executions);

    let pass = 0;
    let fail = 0;
    let error = 0;
    let pending = 0;
    let latestExecDate: Date | null = null;
    const rtts: number[] = [];

    for (const ex of allExecutions) {
      if (ex.evaluation === Evaluation.PASS) pass++;
      else if (ex.evaluation === Evaluation.FAIL) fail++;
      else if (ex.evaluation === Evaluation.ERROR) error++;

      if (
        ex.status === ExecutionStatus.PENDING ||
        ex.status === ExecutionStatus.SENT ||
        ex.status === ExecutionStatus.RUNNING
      ) {
        pending++;
      }

      if (!latestExecDate || ex.createdAt > latestExecDate) {
        latestExecDate = ex.createdAt;
      }

      for (const ev of ex.auditEvidence) {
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
      const latest = c.executions[0] ?? null;
      return {
        id: c.id,
        sourceNodeId: c.sourceNodeId,
        targetId: c.targetId,
        targetName: asset?.name,
        targetIp: asset?.ip ?? null,
        protocol: c.protocol,
        port: c.port,
        vector: c.vector,
        expectedResult: c.expectedResult,
        latestExecution: latest
          ? {
              executionId: latest.executionId,
              status: latest.status,
              evaluation: latest.evaluation,
              evaluatedAt: latest.evaluatedAt ? latest.evaluatedAt.toISOString() : null,
              durationMs: latest.auditEvidence[0]?.durationMs ?? null,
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

    // 1. Cálculo de Calificación de Postura (Posture Grade)
    const rate = campaign.complianceRate;
    let postureGrade = 'F (Crítico - Múltiples Brechas de Seguridad Detectadas)';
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

    // 4. Cadena Criptográfica Inmutable (SHA-256 Checksum de Evidencias)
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
        'Verificar el estado de operación de servicios declarados pero inalcanzables para restaurar su disponibilidad.',
      );
    }
    if (recommendations.length === 0) {
      recommendations.push(
        'Mantener la postura actual de segmentación y programar auditorías periódicas automatizadas con las sondas ESP32.',
      );
    }

    return {
      metadata: {
        auditId: auditId.trim(),
        generatedAt: new Date().toISOString(),
        framework: 'NetGuard-ESP Security Audit Framework v1.0.0',
        laboratory: 'Laboratorio de Redes - Universidad Autónoma de Aguascalientes',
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

  async getHistory(auditId?: string) {
    return this.prisma.testExecution.findMany({
      where: auditId ? { testCase: { auditId: auditId.trim() } } : undefined,
      include: {
        testCase: true,
        auditEvidence: true,
        node: true,
      },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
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
          let title = `Violación de Política de Red en ${c.protocol}/${c.port ?? 'all'}`;
          let description = `El objetivo respondió con resultado '${observed}', contradiciendo la política esperada '${c.expectedResult}'.`;
          let recommendation = 'Revisar la configuración de aislamiento de VLAN y cortafuegos en el switch.';

          if (c.expectedResult === ExpectedResult.BLOCKED && observed === ExpectedResult.ALLOWED) {
            const isHighRiskPort = c.port === 22 || c.port === 23 || c.port === 3306 || c.port === 5432;
            severity = isHighRiskPort ? 'CRITICAL' : 'HIGH';
            title = `Puerto Crítico Expuesto Indebidamente (${c.protocol}/${c.port})`;
            description = `La sonda física '${ex.nodeId}' logró establecer conexión con el puerto ${c.port} de '${asset?.name || c.targetId}', a pesar de que la directiva de seguridad requería bloqueo estricto (BLOCKED).`;
            recommendation = `Aplicar filtro ACL en el gateway para descartar paquetes entrantes al puerto ${c.port} desde este segmento.`;
          } else if (c.expectedResult === ExpectedResult.ALLOWED && observed !== ExpectedResult.ALLOWED) {
            severity = 'MEDIUM';
            title = `Servicio Requerido No Disponible (${c.protocol}/${c.port})`;
            description = `La sonda física '${ex.nodeId}' no pudo alcanzar el puerto ${c.port} de '${asset?.name || c.targetId}' (${observed}).`;
            recommendation = `Comprobar que el servicio esté levantado y que no existan bloqueos de red accidentales.`;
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
            title: `Fallo Técnico en Sonda Durante Ejecución (${ex.errorCode || 'Timeout'})`,
            description: `La sonda '${ex.nodeId}' no pudo concluir la auditoría: ${ex.errorCode || 'Tiempo de espera agotado'}.`,
            recommendation: 'Verificar la alimentación y conectividad de la sonda física ESP32.',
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
            recommendation: 'Mantener las reglas de contención actuales.',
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
