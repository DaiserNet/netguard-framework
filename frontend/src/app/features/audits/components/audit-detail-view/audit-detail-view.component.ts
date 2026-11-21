import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { DatePipe, JsonPipe } from '@angular/common';
import { EvaluationBadgeComponent } from '../../../realtime/components/evaluation-badge/evaluation-badge.component';
import {
  AuditDetail,
  AuditExecutionDetail,
  AuditExecutionEvidence,
  AuditFindingItem,
  AuditTestCaseDetail,
} from '../../models/audit.model';

@Component({
  selector: 'app-audit-detail-view',
  standalone: true,
  imports: [DatePipe, JsonPipe, EvaluationBadgeComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './audit-detail-view.component.html',
  styleUrl: './audit-detail-view.component.scss',
})
export class AuditDetailViewComponent {
  readonly audit = input.required<AuditDetail>();
  readonly closeRequested = output<void>();

  readonly allExecutions = computed(() => {
    return this.audit().testCases.flatMap((tc) => tc.executions);
  });

  readonly totalExecutions = computed(() => this.allExecutions().length);

  readonly passCount = computed(() => {
    return this.allExecutions().filter((e) => e.evaluation === 'PASS').length;
  });

  readonly failCount = computed(() => {
    return this.allExecutions().filter((e) => e.evaluation === 'FAIL').length;
  });

  readonly errorCount = computed(() => {
    return this.allExecutions().filter((e) => e.evaluation === 'ERROR').length;
  });

  readonly findings = computed<AuditFindingItem[]>(() => {
    const items: AuditFindingItem[] = [];

    for (const tc of this.audit().testCases) {
      if (tc.executions.length === 0) {
        items.push(this.buildPendingFinding(tc));
        continue;
      }

      for (const exec of tc.executions) {
        items.push(this.buildExecutionFinding(tc, exec));
      }
    }

    return items;
  });

  readonly exposedPortsCount = computed(() => {
    return this.findings().filter((f) => f.isPortExposed).length;
  });

  private buildPendingFinding(tc: AuditTestCaseDetail): AuditFindingItem {
    const portSuffix = tc.port !== null ? `/${tc.port}` : '';
    return {
      id: `${tc.id}:pending`,
      testCaseId: tc.id,
      executionId: null,
      sourceNodeId: tc.sourceNodeId,
      targetId: tc.targetId,
      vector: tc.vector,
      protocol: tc.protocol,
      port: tc.port,
      exposedPortLabel: `${tc.protocol}${portSuffix} (Sin evaluar)`,
      isPortExposed: false,
      serviceBanner: 'Sin telemetría registrada',
      expectedResult: tc.expectedResult,
      observedResult: null,
      evaluation: null,
      status: 'PENDING',
      durationMs: null,
      securityRecommendation:
        'Ejecutar el caso de prueba desde el Dashboard para auditar este puerto y servicio.',
    };
  }

  private buildExecutionFinding(
    tc: AuditTestCaseDetail,
    exec: AuditExecutionDetail
  ): AuditFindingItem {
    const evidence = this.selectEvidence(exec);
    const details = this.asRecord(evidence?.details);
    const protocol = evidence?.protocol ?? tc.protocol;
    const port = evidence?.port ?? tc.port;
    const observed = exec.observedResult ?? evidence?.observedResult ?? null;
    const isPortExposed = observed === 'ALLOWED';

    const exposedPortLabel = this.resolveExposedPortLabel(
      protocol,
      port,
      observed,
      details
    );
    const serviceBanner = this.resolveServiceBanner(
      protocol,
      port,
      observed,
      exec.durationMs,
      details
    );
    const securityRecommendation = this.resolveSecurityRecommendation(
      tc,
      exec,
      protocol,
      port,
      observed,
      details
    );

    return {
      id: `${tc.id}:${exec.executionId}`,
      testCaseId: tc.id,
      executionId: exec.executionId,
      sourceNodeId: exec.sourceNodeId || tc.sourceNodeId,
      targetId: exec.targetId || tc.targetId,
      vector: tc.vector,
      protocol,
      port,
      exposedPortLabel,
      isPortExposed,
      serviceBanner,
      expectedResult: exec.expectedResult ?? tc.expectedResult,
      observedResult: observed,
      evaluation: exec.evaluation,
      status: exec.status,
      durationMs: exec.durationMs,
      securityRecommendation,
    };
  }

  private selectEvidence(exec: AuditExecutionDetail): AuditExecutionEvidence | null {
    if (!exec.evidence || exec.evidence.length === 0) {
      return null;
    }
    if (exec.evaluationTelemetryId) {
      const matched = exec.evidence.find(
        (ev) => ev.telemetryId === exec.evaluationTelemetryId
      );
      if (matched) return matched;
    }
    return exec.evidence[0] ?? null;
  }

  private asRecord(value: unknown): Record<string, unknown> | null {
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      return value as Record<string, unknown>;
    }
    return null;
  }

  private resolveExposedPortLabel(
    protocol: string,
    port: number | null,
    observed: string | null,
    details: Record<string, unknown> | null
  ): string {
    const rawPorts = details?.['openPorts'] ?? details?.['ports'];
    if (Array.isArray(rawPorts) && rawPorts.length > 0) {
      const joined = rawPorts.map((p) => `${protocol}/${String(p)}`).join(', ');
      return observed === 'ALLOWED' ? `${joined} (Expuesto)` : `${joined} (Cerrado/Filtrado)`;
    }

    const endpoint = port !== null ? `${protocol}/${port}` : protocol;
    if (observed === 'ALLOWED') {
      return `${endpoint} (Expuesto)`;
    }
    if (observed === 'BLOCKED' || observed === 'UNREACHABLE') {
      return `${endpoint} (Cerrado/Filtrado)`;
    }
    return `${endpoint} (Sin confirmar)`;
  }

  private resolveServiceBanner(
    protocol: string,
    port: number | null,
    observed: string | null,
    durationMs: number | null,
    details: Record<string, unknown> | null
  ): string {
    const responseObj = this.asRecord(details?.['response']);
    const explicitBanner =
      details?.['banner'] ??
      details?.['serviceBanner'] ??
      details?.['service'] ??
      details?.['server'] ??
      responseObj?.['banner'] ??
      responseObj?.['server'];

    if (typeof explicitBanner === 'string' && explicitBanner.trim().length > 0) {
      return explicitBanner.trim();
    }

    if (observed === 'ALLOWED') {
      switch (port) {
        case 22:
          return 'SSH-2.0-OpenSSH (Servicio SSH activo)';
        case 80:
          return 'HTTP/1.1 200 OK (Servidor Web HTTP activo)';
        case 443:
          return 'TLSv1.3 Handshake OK (Servicio HTTPS activo)';
        case 3306:
          return 'MySQL Handshake v10 (Base de datos MySQL activa)';
        case 5432:
          return 'PostgreSQL Protocol v3.0 (Base de datos PostgreSQL activa)';
        case 1883:
        case 8883:
          return 'MQTT CONNACK (Broker MQTT activo)';
        default: {
          const latencySuffix = durationMs !== null ? ` (${durationMs} ms)` : '';
          return `ACK / Servicio activo en ${protocol}${port !== null ? ':' + port : ''}${latencySuffix}`;
        }
      }
    }

    if (observed === 'BLOCKED') {
      return 'Sin banner (Tráfico filtrado / RST por política de segmentación)';
    }

    if (observed === 'UNREACHABLE') {
      return 'Sin banner (Host o segmento de red inalcanzable)';
    }

    return 'Sin banner de servicio capturado';
  }

  private resolveSecurityRecommendation(
    tc: AuditTestCaseDetail,
    exec: AuditExecutionDetail,
    protocol: string,
    port: number | null,
    observed: string | null,
    details: Record<string, unknown> | null
  ): string {
    const explicitRec =
      details?.['recommendation'] ?? details?.['securityRecommendation'];
    if (typeof explicitRec === 'string' && explicitRec.trim().length > 0) {
      return explicitRec.trim();
    }

    const endpoint = port !== null ? `${protocol}/${port}` : protocol;
    const source = exec.sourceNodeId || tc.sourceNodeId;
    const target = exec.targetId || tc.targetId;

    if (exec.evaluation === 'FAIL' && observed === 'ALLOWED') {
      return `Restringir en firewall/ACL el puerto expuesto (${endpoint}) entre ${source} y ${target}, aislar el segmento lógico y ocultar banners de versión del servicio.`;
    }

    if (exec.evaluation === 'FAIL') {
      return `Verificar reglas de encaminamiento y listas de control de acceso (ACL) entre ${source} y ${target} que impiden el resultado esperado (${exec.expectedResult}) en ${endpoint}.`;
    }

    if (exec.evaluation === 'ERROR') {
      return `Inspeccionar conectividad del nodo auditor ${source}, canal MQTT y disponibilidad de ${target} en ${endpoint}; reintentar la ejecución tras validar telemetría.`;
    }

    if (exec.evaluation === 'PASS' && observed === 'ALLOWED') {
      return `Acceso permitido conforme a la política. Aplicar endurecimiento de banners (hardening) y monitoreo continuo sobre ${endpoint} en ${target}.`;
    }

    if (exec.evaluation === 'PASS') {
      return `Política de contención verificada en ${endpoint}. Mantener regla de bloqueo en el firewall entre ${source} y ${target}.`;
    }

    return 'Recolectar telemetría confirmada del nodo auditor para emitir recomendaciones de seguridad.';
  }
}
