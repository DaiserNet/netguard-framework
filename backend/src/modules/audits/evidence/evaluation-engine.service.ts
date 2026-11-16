import { Injectable } from '@nestjs/common';
import type { DnsDetailsDto, TlsDetailsDto } from './dto/telemetry-payload.dto';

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
  dnsDetails?: DnsDetailsDto | Record<string, unknown>;
  tlsDetails?: TlsDetailsDto | Record<string, unknown>;
  durationMs?: number;
  rttMs?: number;
  rawDiagnostic?: string;
}

@Injectable()
export class EvaluationEngineService {
  /**
   * Evalua el resultado observado contra la politica de seguridad esperada (BE-05 / BE-06 / HU-014).
   *
   * Reglas de evaluacion forense:
   * 1. Una conexion exitosa (SYN-ACK) demuestra accesibilidad de red inequivoca.
   * 2. Un rechazo (TCP RST) confirma que el paquete alcanzo el destino o firewall con regla activa REJECT.
   * 3. Un Timeout es consistente con DROP en firewall stateful, pero se acompana de nota metodologica.
   * 4. En LIMITED_RECON, la presencia de cualquier puerto abierto en politica BLOCKED dictamina FAIL.
   * 5. En DNS_CHECK, se evaluan servidores, RCODE y respuestas distinguiendo NXDOMAIN de fallo de red (BE-06).
   * 6. En TLS_CHECK, se evalua version, validez del certificado y handshake sin asumir error por omision (BE-06).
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

    // 3. Evaluacion DNS para vector DNS_CHECK (BE-06 / EDGE-07)
    const isDnsVector = normVector === 'DNS_CHECK' || Boolean(options?.dnsDetails);
    if (isDnsVector) {
      return this.evaluateDnsCheck(normExpected, normObserved, normStatus, error, options);
    }

    // 4. Evaluacion TLS para vectores TLS_CHECK y TLS_AUDIT (BE-06 / EDGE-08)
    const isTlsVector =
      normVector === 'TLS_CHECK' || normVector === 'TLS_AUDIT' || Boolean(options?.tlsDetails);
    if (isTlsVector) {
      return this.evaluateTlsCheck(normExpected, normObserved, normStatus, error, options);
    }

    // 5. Evaluacion multi-puerto para LIMITED_RECON / RECONNAISSANCE / TCP_PORT_CHECK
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

    // 6. Evaluacion puntual de vector TCP_CONNECT / CONNECTIVITY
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

  private evaluateDnsCheck(
    expected: string,
    observed: string,
    status: string,
    error?: string,
    options?: EvaluationOptions,
  ): EvaluationResult {
    const dns = (options?.dnsDetails ?? {}) as Partial<DnsDetailsDto>;
    const queryDomain = dns.queryDomain || options?.targetIp || 'dominio';
    const serverInfo = dns.server ? ` (servidor ${dns.server})` : '';
    const rcode = (dns.responseCode || '').toUpperCase();
    const resolvedIps = Array.isArray(dns.resolvedIps) ? dns.resolvedIps : [];

    // 1. Fallo de red / timeout hacia el servidor DNS
    if (status === 'TIMEOUT' || rcode === 'TIMEOUT') {
      const diagnostic = options?.rawDiagnostic || 'DNS_SERVER_TIMEOUT_DROP';
      const forensicNote =
        `Tiempo de espera agotado consultando el servidor DNS${serverInfo}. Consistente con regla DROP de firewall perimetral (puerto 53 UDP/TCP) o servidor DNS inactivo. Nota metodologica: Un timeout de red no puede aislar por si solo una caida del servicio de una regla de filtrado.`;

      if (expected === 'BLOCKED' || expected === 'UNREACHABLE') {
        return {
          verdict: 'PASS',
          reason: `Politica cumplida: consulta DNS no respondida dentro del tiempo de espera (esperado ${expected})`,
          diagnostic,
          forensicNote,
          isConclusive: true,
        };
      }

      return {
        verdict: 'FAIL',
        reason: `Violacion de politica: se esperaba resolucion DNS activa (ALLOWED), pero el servidor no respondio por timeout`,
        diagnostic: 'DNS_SERVER_TIMEOUT',
        forensicNote,
        isConclusive: true,
      };
    }

    // 2. Rechazo explicito (RST o REFUSED)
    if (status === 'REFUSED' || rcode === 'REFUSED') {
      const diagnostic = options?.rawDiagnostic || 'DNS_QUERY_REFUSED';
      const forensicNote =
        `Consulta DNS rechazada explicitamente por el servidor${serverInfo} (RCODE REFUSED) o paquete descartado con rechazo activo (REJECT) por firewall perimetral.`;

      if (expected === 'BLOCKED') {
        return {
          verdict: 'PASS',
          reason: `Politica cumplida: consulta DNS rechazada como lo exigia la politica (BLOCKED)`,
          diagnostic,
          forensicNote,
          isConclusive: true,
        };
      }

      return {
        verdict: 'FAIL',
        reason: `Violacion de politica: esperado ${expected}, pero la consulta DNS fue rechazada (REFUSED)`,
        diagnostic,
        forensicNote,
        isConclusive: true,
      };
    }

    // 3. Servidor o ruta inalcanzable
    if (status === 'UNREACHABLE') {
      const diagnostic = options?.rawDiagnostic || 'DNS_SERVER_UNREACHABLE';
      const forensicNote =
        `Servidor DNS${serverInfo} inalcanzable a nivel de red (ICMP Destination Unreachable / sin ruta). Demuestra aislamiento fisico o logico del segmento.`;

      if (expected === 'UNREACHABLE' || expected === 'BLOCKED') {
        return {
          verdict: 'PASS',
          reason: `Politica cumplida: servidor DNS inalcanzable conforme a politica de aislamiento (${expected})`,
          diagnostic,
          forensicNote,
          isConclusive: true,
        };
      }

      return {
        verdict: 'FAIL',
        reason: `Violacion de politica: esperado ${expected}, pero el servidor DNS fue inalcanzable`,
        diagnostic,
        forensicNote,
        isConclusive: true,
      };
    }

    // 4. Respuesta NXDOMAIN (el nombre no existe en la zona DNS o fue bloqueado por sinkhole)
    if (rcode === 'NXDOMAIN') {
      const diagnostic = 'DNS_NXDOMAIN_BLOCKED';
      const forensicNote =
        `El servidor DNS${serverInfo} retorno NXDOMAIN (Non-Existent Domain). El nombre '${queryDomain}' no se encuentra registrado o fue bloqueado mediante DNS sinkhole/blackhole.`;

      if (expected === 'BLOCKED') {
        return {
          verdict: 'PASS',
          reason: `Politica cumplida: el servidor DNS retorno NXDOMAIN confirmando que '${queryDomain}' no es resoluble`,
          diagnostic,
          forensicNote,
          isConclusive: true,
        };
      }

      return {
        verdict: 'FAIL',
        reason: `Violacion de politica: se esperaba resolucion valida (ALLOWED), pero el servidor retorno NXDOMAIN para '${queryDomain}'`,
        diagnostic: 'EXPECTED_DOMAIN_NOT_FOUND',
        forensicNote,
        isConclusive: true,
      };
    }

    // 5. Respuesta SERVFAIL (falla interna del servidor DNS o de upstream)
    if (rcode === 'SERVFAIL') {
      const diagnostic = 'DNS_SERVFAIL';
      const forensicNote =
        `El servidor DNS${serverInfo} retorno SERVFAIL (Server Failure). Fallo de zona recursiva, zona no autoritativa o error de validacion DNSSEC.`;

      if (expected === 'BLOCKED') {
        return {
          verdict: 'PASS',
          reason: `Politica cumplida: resolucion DNS no completada (SERVFAIL)`,
          diagnostic: 'DNS_SERVFAIL_BLOCKED',
          forensicNote,
          isConclusive: true,
        };
      }

      return {
        verdict: 'FAIL',
        reason: `Fallo del servidor DNS (SERVFAIL) al consultar '${queryDomain}'`,
        diagnostic,
        forensicNote,
        isConclusive: true,
      };
    }

    // 6. Respuesta NOERROR (resolucion procesada)
    if (rcode === 'NOERROR' || status === 'SUCCESS') {
      if (resolvedIps.length > 0) {
        const ipsStr = resolvedIps.join(', ');
        const forensicNote =
          `Resolucion DNS completada exitosamente. El servidor${serverInfo} entrego registros [${ipsStr}] para '${queryDomain}'.`;

        if (expected === 'ALLOWED') {
          return {
            verdict: 'PASS',
            reason: `Politica cumplida: dominio '${queryDomain}' resuelto satisfactoriamente hacia [${ipsStr}]`,
            diagnostic: 'DNS_RESOLUTION_SUCCESS',
            forensicNote,
            isConclusive: true,
          };
        }

        return {
          verdict: 'FAIL',
          reason: `Violacion de politica: se esperaba BLOCKED pero el dominio '${queryDomain}' resolvio hacia [${ipsStr}]`,
          diagnostic: 'UNAUTHORIZED_DNS_RESOLUTION',
          forensicNote:
            `Incumplimiento de politica de aislamiento: la sonda logro resolver el nombre '${queryDomain}' hacia [${ipsStr}] cuando debia estar bloqueado.`,
          isConclusive: true,
        };
      }

      // NOERROR pero sin registros (NODATA)
      if (expected === 'BLOCKED') {
        return {
          verdict: 'PASS',
          reason: `Politica cumplida: no se obtuvieron registros de direccion para '${queryDomain}'`,
          diagnostic: 'DNS_NO_RECORDS_BLOCKED',
          forensicNote: `El servidor DNS retorno NOERROR pero sin registros A/AAAA (NODATA). El activo no expone direcciones IP.`,
          isConclusive: true,
        };
      }

      return {
        verdict: 'FAIL',
        reason: `Violacion de politica: se esperaba resolucion activa (ALLOWED), pero no se obtuvieron IPs para '${queryDomain}'`,
        diagnostic: 'DNS_NO_RECORDS_FOUND',
        forensicNote: `Respuesta NODATA: el nombre existe pero carece de registros de direccion solicitados.`,
        isConclusive: true,
      };
    }

    // 7. Manejo por defecto segun igualdad expected vs observed
    if (expected === observed) {
      return {
        verdict: 'PASS',
        reason: `Politica cumplida: resultado observado (${observed}) coincide con lo esperado`,
        diagnostic: rcode || status,
        isConclusive: true,
      };
    }

    return {
      verdict: 'FAIL',
      reason: `Violacion de politica: esperado ${expected}, pero se observo ${observed} (RCODE: ${rcode || status})`,
      diagnostic: rcode || status,
      isConclusive: true,
    };
  }

  private evaluateTlsCheck(
    expected: string,
    observed: string,
    status: string,
    error?: string,
    options?: EvaluationOptions,
  ): EvaluationResult {
    const tls = (options?.tlsDetails ?? {}) as Partial<TlsDetailsDto>;
    const hostInfo = tls.hostname || options?.targetIp || 'servicio seguro';
    const portInfo = options?.port ? `:${options.port}` : ':443';
    const versionStr = tls.tlsVersion || 'TLS';
    const cipherStr = tls.cipherSuite || 'cifrado activo';
    const validationError = tls.validationError || tls.error || error;

    // 1. Fallo de conexion a nivel de red antes/durante handshake
    if (status === 'TIMEOUT') {
      const diagnostic = options?.rawDiagnostic || 'TLS_TIMEOUT_DROP';
      const forensicNote =
        `Tiempo de espera agotado al conectar al puerto seguro ${portInfo}. Consistente con filtrado de paquetes (DROP) en firewall stateful perimetral. Advertencia metodologica: Latencia extrema o caida del host producen el mismo sintoma.`;

      if (expected === 'BLOCKED' || expected === 'UNREACHABLE') {
        return {
          verdict: 'PASS',
          reason: `Politica cumplida: conexion TLS no establecida dentro del timeout (esperado ${expected})`,
          diagnostic,
          forensicNote,
          isConclusive: true,
        };
      }

      return {
        verdict: 'FAIL',
        reason: `Violacion de politica: se esperaba servicio TLS accesible (ALLOWED), pero la conexion expiro por timeout`,
        diagnostic: 'TLS_CONNECTION_TIMEOUT',
        forensicNote,
        isConclusive: true,
      };
    }

    if (status === 'REFUSED') {
      const diagnostic = options?.rawDiagnostic || 'TLS_PORT_CLOSED_OR_REJECTED';
      const forensicNote =
        `Conexion rechazada activamente mediante TCP RST en puerto ${portInfo}. Demuestra que el paquete alcanzo el objetivo o una regla explicita REJECT en OPNsense.`;

      if (expected === 'BLOCKED') {
        return {
          verdict: 'PASS',
          reason: `Politica cumplida: conexion TLS rechazada activamente (BLOCKED)`,
          diagnostic,
          forensicNote,
          isConclusive: true,
        };
      }

      return {
        verdict: 'FAIL',
        reason: `Violacion de politica: esperado ${expected}, pero la conexion TLS fue rechazada (TCP RST)`,
        diagnostic: 'TLS_CONNECTION_REFUSED',
        forensicNote,
        isConclusive: true,
      };
    }

    if (status === 'UNREACHABLE') {
      const diagnostic = options?.rawDiagnostic || 'TLS_ROUTE_UNREACHABLE';
      const forensicNote =
        `Destino TLS inalcanzable a nivel de enrutamiento (ICMP Unreachable / Sin ruta al host).`;

      if (expected === 'UNREACHABLE' || expected === 'BLOCKED') {
        return {
          verdict: 'PASS',
          reason: `Politica cumplida: servicio TLS inalcanzable (${expected})`,
          diagnostic,
          forensicNote,
          isConclusive: true,
        };
      }

      return {
        verdict: 'FAIL',
        reason: `Violacion de politica: esperado ${expected}, pero el servicio TLS fue inalcanzable`,
        diagnostic,
        forensicNote,
        isConclusive: true,
      };
    }

    // 2. Handshake completado exitosamente y certificado verificado
    const isHandshakeOk = tls.handshakeSuccessful !== false && status === 'SUCCESS';
    const isCertValid = !validationError && tls.certificateValid !== false;

    if (isHandshakeOk && isCertValid) {
      const forensicNote =
        `Negociacion TLS completada con exito (${versionStr}, ${cipherStr}). Certificado X.509 (${tls.peerCertificateSubject || hostInfo}) verificado satisfactoriamente contra la autoridad emisora.`;

      if (expected === 'ALLOWED') {
        return {
          verdict: 'PASS',
          reason: `Politica cumplida: negociacion TLS exitosa (${versionStr}) hacia ${hostInfo}${portInfo}`,
          diagnostic: 'TLS_NEGOTIATION_SUCCESS',
          forensicNote,
          isConclusive: true,
        };
      }

      return {
        verdict: 'FAIL',
        reason: `Violacion de politica: se esperaba BLOCKED pero el servicio TLS esta accesible y operativo (${versionStr})`,
        diagnostic: 'UNAUTHORIZED_TLS_SERVICE_ACCESSIBLE',
        forensicNote:
          `Incumplimiento de segmentacion: se establecio una sesion TLS autorizada con ${hostInfo}${portInfo} cuando debia estar restringida.`,
        isConclusive: true,
      };
    }

    // 3. Fallo de validacion criptografica (certificado invalido / handshake no completado)
    if (!isHandshakeOk || !isCertValid) {
      const reasonDetail = validationError || 'Handshake TLS interrumpido o certificado no confiable';
      const forensicNote =
        expected === 'BLOCKED'
          ? `Fallo de validacion TLS esperado: ${reasonDetail}. La sonda rechazo la conexion no confiable conforme a la politica.`
          : `Fallo en la negociacion de seguridad TLS: ${reasonDetail}. Certificado presentado por ${hostInfo}${portInfo} no supero la verificacion estricta.`;

      if (expected === 'BLOCKED') {
        return {
          verdict: 'PASS',
          reason: `Politica cumplida: negociacion TLS rechazada como se esperaba (${reasonDetail})`,
          diagnostic: 'TLS_CERTIFICATE_REJECTED',
          forensicNote,
          isConclusive: true,
        };
      }

      return {
        verdict: 'FAIL',
        reason: `Violacion de politica: se esperaba comunicacion segura valida (ALLOWED), pero fallo la verificacion TLS (${reasonDetail})`,
        diagnostic: 'TLS_CERTIFICATE_VALIDATION_FAILED',
        forensicNote,
        isConclusive: true,
      };
    }

    // 4. Default por igualdad
    if (expected === observed) {
      return {
        verdict: 'PASS',
        reason: `Politica cumplida: resultado observado (${observed}) coincide con lo esperado`,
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
}
