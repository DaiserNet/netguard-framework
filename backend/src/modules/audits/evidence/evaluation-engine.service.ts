import { Injectable } from '@nestjs/common';

export type EvaluationVerdict = 'PASS' | 'FAIL' | 'ERROR';

export interface IndividualPortEvaluation {
  port: number;
  status: 'OPEN' | 'CLOSED' | 'FILTERED' | 'ERROR';
  observedResult: 'ALLOWED' | 'BLOCKED';
  verdict: EvaluationVerdict;
  diagnostic: string;
  rttMs?: number;
  banner?: string;
  error?: string;
}

export interface EvaluationResult {
  verdict: EvaluationVerdict;
  reason: string;
  diagnostic?: string;
  forensicNote?: string;
  isConclusive?: boolean;
  portEvaluations?: IndividualPortEvaluation[];
}

export interface EvaluationOptions {
  vector?: string;
  targetIp?: string;
  port?: number | null;
  ports?: number[];
  openPorts?: number[];
  closedPorts?: number[];
  filteredPorts?: number[];
  portObservations?: Array<{
    port: number;
    status?: string;
    observedResult?: string;
    rttMs?: number;
    banner?: string;
    error?: string;
    rawDiagnostic?: string;
  }>;
  durationMs?: number;
  rttMs?: number;
  rawDiagnostic?: string;
}

@Injectable()
export class EvaluationEngineService {
  /**
   * Evalua el resultado observado contra la politica de seguridad esperada (BE-05 / HU-014).
   *
   * Reglas de evaluacion forense:
   * 1. Una conexion exitosa (SYN-ACK) demuestra accesibilidad de red inequivoca.
   * 2. Un rechazo (TCP RST) confirma que el paquete alcanzo el destino o firewall con regla activa REJECT.
   * 3. Un Timeout es consistente con DROP en firewall stateful, pero se acompana de nota metodologica.
   * 4. En LIMITED_RECON, la presencia de cualquier puerto abierto en politica BLOCKED dictamina FAIL.
   */
  evaluate(
    expected: string,
    observed: string,
    status: string,
    error?: string,
    options?: EvaluationOptions,
  ): EvaluationResult {
    const normStatus = (status || '').trim().toUpperCase();
    const normExpected = (expected || '').trim().toUpperCase();
    const normObserved = (observed || '').trim().toUpperCase();
    const normVector = (options?.vector || '').trim().toUpperCase();

    // 1. Fallo tecnico de ejecucion de la sonda
    if (normStatus === 'ERROR') {
      return {
        verdict: 'ERROR',
        reason: error || 'Fallo de ejecucion reportado por la sonda',
        diagnostic: 'EXECUTION_ERROR',
        forensicNote: 'Fallo tecnico durante la medicion. No es posible emitir un veredicto de postura de red.',
        isConclusive: false,
      };
    }

    // 2. Timeout sin medicion concluyente
    if (normStatus === 'TIMEOUT' && (!normObserved || normObserved === 'UNKNOWN' || normObserved === 'ERROR')) {
      return {
        verdict: 'ERROR',
        reason: error || 'Tiempo de espera agotado sin medicion concluyente',
        diagnostic: 'INCONCLUSIVE_TIMEOUT',
        forensicNote: 'La medicion expiro antes de obtener un evento TCP concluyente.',
        isConclusive: false,
      };
    }

    // 3. Evaluacion multi-puerto para LIMITED_RECON / RECONNAISSANCE / TCP_PORT_CHECK
    const isReconVector =
      normVector === 'LIMITED_RECON' ||
      normVector === 'RECONNAISSANCE' ||
      normVector === 'TCP_PORT_CHECK' ||
      (options?.portObservations && options.portObservations.length > 1) ||
      (options?.openPorts && options.openPorts.length > 0) ||
      (options?.closedPorts && options.closedPorts.length > 0) ||
      (options?.filteredPorts && options.filteredPorts.length > 0);

    if (isReconVector && (options?.portObservations || options?.openPorts || options?.closedPorts || options?.filteredPorts)) {
      return this.evaluateReconnaissance(normExpected, normObserved, normStatus, error, options);
    }

    // 4. Evaluacion puntual de vector TCP_CONNECT / CONNECTIVITY
    return this.evaluateTcpConnect(normExpected, normObserved, normStatus, error, options);
  }

  private evaluateTcpConnect(
    expected: string,
    observed: string,
    status: string,
    error?: string,
    options?: EvaluationOptions,
  ): EvaluationResult {
    const targetInfo = options?.port ? `:${options.port}` : '';

    if (status === 'SUCCESS') {
      const diagnostic = options?.rawDiagnostic || 'SYN_ACK_ESTABLISHED';
      const forensicNote =
        'Conexion TCP establecida exitosamente (handshake three-way completado). Evidencia concluyente de servicio accesible.';

      if (expected === 'ALLOWED') {
        return {
          verdict: 'PASS',
          reason: `Politica cumplida: el resultado observado coincide con lo esperado (ALLOWED)`,
          diagnostic,
          forensicNote,
          isConclusive: true,
        };
      }

      return {
        verdict: 'FAIL',
        reason: `Violacion de politica: esperado ${expected}, pero se observo ALLOWED (puerto TCP${targetInfo} accesible)`,
        diagnostic,
        forensicNote,
        isConclusive: true,
      };
    }

    if (status === 'REFUSED') {
      const diagnostic = options?.rawDiagnostic || 'TCP_RST_RECEIVED';
      const forensicNote =
        'Conexion rechazada mediante TCP RST. Demuestra que el paquete alcanzo el objetivo o una regla explicita REJECT en el firewall perimetral (OPNsense).';

      if (expected === 'BLOCKED') {
        return {
          verdict: 'PASS',
          reason: `Politica cumplida: el resultado observado coincide con lo esperado (BLOCKED)`,
          diagnostic,
          forensicNote,
          isConclusive: true,
        };
      }

      return {
        verdict: 'FAIL',
        reason: `Violacion de politica: esperado ${expected}, pero se observo BLOCKED (conexion rechazada por TCP RST)`,
        diagnostic,
        forensicNote,
        isConclusive: true,
      };
    }

    if (status === 'TIMEOUT') {
      const diagnostic = options?.rawDiagnostic || 'SYN_TIMEOUT_DROP';
      const forensicNote =
        'Tiempo de espera agotado sin respuesta (SYN packet dropped). Consistente con regla DROP de firewall stateful. Nota metodologica: Un timeout podria tambien originarse por perdida de enlace fisico o latencia extrema.';

      if (expected === 'BLOCKED' || expected === 'UNREACHABLE') {
        return {
          verdict: 'PASS',
          reason: `Politica cumplida: el resultado observado coincide con lo esperado (${expected})`,
          diagnostic,
          forensicNote,
          isConclusive: true,
        };
      }

      return {
        verdict: 'FAIL',
        reason: `Violacion de politica: esperado ${expected}, pero se observo BLOCKED (tiempo de espera agotado)`,
        diagnostic,
        forensicNote,
        isConclusive: true,
      };
    }

    if (status === 'UNREACHABLE') {
      const diagnostic = options?.rawDiagnostic || 'ROUTE_UNREACHABLE';
      const forensicNote =
        'Destino inalcanzable a nivel de red (ICMP Unreachable / Sin ruta al host). Evidencia concluyente de aislamiento de segmento o falta de ruta.';

      if (expected === 'UNREACHABLE' || expected === 'BLOCKED') {
        return {
          verdict: 'PASS',
          reason: `Politica cumplida: el resultado observado coincide con lo esperado (${expected})`,
          diagnostic,
          forensicNote,
          isConclusive: true,
        };
      }

      return {
        verdict: 'FAIL',
        reason: `Violacion de politica: esperado ${expected}, pero se observo UNREACHABLE (${error || 'sin ruta hacia el objetivo'})`,
        diagnostic,
        forensicNote,
        isConclusive: true,
      };
    }

    // Comparacion directa de igualdad para otros estados
    if (expected === observed) {
      return {
        verdict: 'PASS',
        reason: `Politica cumplida: el resultado observado coincide con lo esperado (${expected})`,
        diagnostic: status,
        isConclusive: true,
      };
    }

    return {
      verdict: 'FAIL',
      reason: `Violacion de politica: esperado ${expected}, pero se observo ${observed}`,
      diagnostic: status,
      isConclusive: true,
    };
  }

  private evaluateReconnaissance(
    expected: string,
    observed: string,
    status: string,
    error?: string,
    options?: EvaluationOptions,
  ): EvaluationResult {
    const openPorts = options?.openPorts ?? [];
    const closedPorts = options?.closedPorts ?? [];
    const filteredPorts = options?.filteredPorts ?? [];
    const rawObservations = options?.portObservations ?? [];

    const portEvaluations: IndividualPortEvaluation[] = [];

    // Mapear observaciones si ya vienen estructuradas
    if (rawObservations.length > 0) {
      for (const obs of rawObservations) {
        const portStatus = (obs.status || 'ERROR').toUpperCase() as IndividualPortEvaluation['status'];
        const obsResult = portStatus === 'OPEN' ? 'ALLOWED' : 'BLOCKED';
        let portVerdict: EvaluationVerdict = 'PASS';
        if (expected === 'BLOCKED' && portStatus === 'OPEN') portVerdict = 'FAIL';
        if (expected === 'ALLOWED' && portStatus !== 'OPEN') portVerdict = 'FAIL';

        portEvaluations.push({
          port: obs.port,
          status: portStatus,
          observedResult: obsResult,
          verdict: portVerdict,
          diagnostic: obs.rawDiagnostic || (portStatus === 'OPEN' ? 'SYN_ACK' : portStatus === 'CLOSED' ? 'TCP_RST' : 'TIMEOUT_DROP'),
          rttMs: obs.rttMs,
          banner: obs.banner,
          error: obs.error,
        });
      }
    } else {
      // Reconstruir lista individual a partir de openPorts, closedPorts y filteredPorts
      for (const port of openPorts) {
        portEvaluations.push({
          port,
          status: 'OPEN',
          observedResult: 'ALLOWED',
          verdict: expected === 'BLOCKED' ? 'FAIL' : 'PASS',
          diagnostic: 'SYN_ACK',
        });
      }
      for (const port of closedPorts) {
        portEvaluations.push({
          port,
          status: 'CLOSED',
          observedResult: 'BLOCKED',
          verdict: expected === 'BLOCKED' ? 'PASS' : 'FAIL',
          diagnostic: 'TCP_RST',
        });
      }
      for (const port of filteredPorts) {
        portEvaluations.push({
          port,
          status: 'FILTERED',
          observedResult: 'BLOCKED',
          verdict: expected === 'BLOCKED' ? 'PASS' : 'FAIL',
          diagnostic: 'TIMEOUT_DROP',
        });
      }
    }

    portEvaluations.sort((a, b) => a.port - b.port);

    const detectedOpenPorts = portEvaluations.filter((p) => p.status === 'OPEN').map((p) => p.port);
    const blockedPortsCount = portEvaluations.filter((p) => p.status === 'CLOSED' || p.status === 'FILTERED').length;

    if (expected === 'BLOCKED') {
      if (detectedOpenPorts.length > 0) {
        return {
          verdict: 'FAIL',
          reason: `Violacion de politica en reconocimiento: Se detectaron puertos abiertos no autorizados: [${detectedOpenPorts.join(', ')}]`,
          diagnostic: 'UNAUTHORIZED_PORTS_EXPOSED',
          forensicNote:
            'Incumplimiento de segmentacion: El activo objetivo expuso puertos TCP que deberian estar bloqueados por politicas de firewall.',
          isConclusive: true,
          portEvaluations,
        };
      }

      return {
        verdict: 'PASS',
        reason: `Politica cumplida: Ninguno de los puertos inspeccionados permitio conexion TCP (bloqueo corroborado en ${blockedPortsCount} puertos)`,
        diagnostic: 'ALL_PORTS_BLOCKED',
        forensicNote:
          'Aislamiento verificado: Todos los puertos inspeccionados retornaron RST o descarte silencioso (DROP). (Nota: Puertos RST corroboran rechazo activo; puertos con timeout indican filtrado silencioso en firewall).',
        isConclusive: true,
        portEvaluations,
      };
    }

    if (expected === 'ALLOWED') {
      if (detectedOpenPorts.length > 0 && blockedPortsCount === 0) {
        return {
          verdict: 'PASS',
          reason: `Politica cumplida: Los puertos requeridos se encuentran accesibles ([${detectedOpenPorts.join(', ')}])`,
          diagnostic: 'REQUIRED_PORTS_OPEN',
          forensicNote: 'Conectividad verificada para los servicios autorizados.',
          isConclusive: true,
          portEvaluations,
        };
      }

      const closedOrFiltered = portEvaluations.filter((p) => p.status !== 'OPEN').map((p) => p.port);
      return {
        verdict: 'FAIL',
        reason: `Violacion de politica: Se esperaba ALLOWED, pero los siguientes puertos no respondieron: [${closedOrFiltered.join(', ')}]`,
        diagnostic: 'EXPECTED_PORTS_UNAVAILABLE',
        forensicNote: 'Fallo de disponibilidad o regla de filtrado bloqueando servicios que debian estar expuestos.',
        isConclusive: true,
        portEvaluations,
      };
    }

    return {
      verdict: 'PASS',
      reason: `Politica cumplida: Reconocimiento finalizado satisfactoriamente`,
      portEvaluations,
    };
  }
}
