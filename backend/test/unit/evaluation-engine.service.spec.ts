import { EvaluationEngineService } from '../../src/modules/audits/evidence/evaluation-engine.service';

describe('EvaluationEngineService (NE-39 / HU-014, BE-05 / Evaluacion Forense TCP y Recon)', () => {
  let service: EvaluationEngineService;

  beforeEach(() => {
    service = new EvaluationEngineService();
  });

  describe('Reglas Base y Retrocompatibilidad (HU-014)', () => {
    it('debe emitir veredicto PASS cuando el resultado observado coincide con la politica esperada (ALLOWED)', () => {
      const result = service.evaluate('ALLOWED', 'ALLOWED', 'SUCCESS');
      expect(result.verdict).toBe('PASS');
      expect(result.reason).toContain('Politica cumplida');
    });

    it('debe emitir veredicto PASS cuando la politica exige BLOCKED y se observa BLOCKED', () => {
      const result = service.evaluate('BLOCKED', 'BLOCKED', 'REFUSED');
      expect(result.verdict).toBe('PASS');
      expect(result.reason).toContain('Politica cumplida');
    });

    it('debe emitir veredicto PASS ante timeout interpretado como puerto bloqueado cuando se esperaba BLOCKED', () => {
      const result = service.evaluate('BLOCKED', 'BLOCKED', 'TIMEOUT');
      expect(result.verdict).toBe('PASS');
      expect(result.reason).toContain('Politica cumplida');
    });

    it('debe emitir veredicto FAIL cuando la politica exige BLOCKED pero el puerto responde ALLOWED', () => {
      const result = service.evaluate('BLOCKED', 'ALLOWED', 'SUCCESS');
      expect(result.verdict).toBe('FAIL');
      expect(result.reason).toContain('Violacion de politica');
    });

    it('debe emitir veredicto FAIL cuando se esperaba ALLOWED pero el servicio estuvo inaccesible (BLOCKED)', () => {
      const result = service.evaluate('ALLOWED', 'BLOCKED', 'TIMEOUT');
      expect(result.verdict).toBe('FAIL');
      expect(result.reason).toContain('Violacion de politica');
    });

    it('debe emitir veredicto ERROR cuando la sonda reporta status ERROR de hardware o red', () => {
      const result = service.evaluate('ALLOWED', 'UNKNOWN', 'ERROR', 'Fallo de comunicacion con el socket');
      expect(result.verdict).toBe('ERROR');
      expect(result.reason).toBe('Fallo de comunicacion con el socket');
    });

    it('debe emitir veredicto ERROR ante TIMEOUT sin resultado concluyente', () => {
      const result = service.evaluate('ALLOWED', 'UNKNOWN', 'TIMEOUT');
      expect(result.verdict).toBe('ERROR');
      expect(result.reason).toContain('Tiempo de espera agotado');
    });

    it('debe normalizar cadenas con mayusculas, minusculas y espacios en blanco', () => {
      const result = service.evaluate(' allowed ', 'ALLOWED', ' success ');
      expect(result.verdict).toBe('PASS');
    });
  });

  describe('Diferenciacion Forense de Respuestas TCP (BE-05)', () => {
    it('debe calificar SYN-ACK (SUCCESS) como evidencia concluyente de accesibilidad', () => {
      const result = service.evaluate('ALLOWED', 'ALLOWED', 'SUCCESS', undefined, {
        vector: 'TCP_CONNECT',
        port: 8080,
      });

      expect(result.verdict).toBe('PASS');
      expect(result.diagnostic).toBe('SYN_ACK_ESTABLISHED');
      expect(result.isConclusive).toBe(true);
      expect(result.forensicNote).toContain('Evidencia concluyente de servicio accesible');
    });

    it('debe registrar el rechazo explicito TCP RST (REFUSED) y notar regla REJECT de firewall', () => {
      const result = service.evaluate('BLOCKED', 'BLOCKED', 'REFUSED', undefined, {
        vector: 'TCP_CONNECT',
        port: 22,
      });

      expect(result.verdict).toBe('PASS');
      expect(result.diagnostic).toBe('TCP_RST_RECEIVED');
      expect(result.isConclusive).toBe(true);
      expect(result.forensicNote).toContain('TCP RST');
      expect(result.forensicNote).toContain('OPNsense');
    });

    it('debe emitir veredicto PASS ante TIMEOUT pero registrar la limitacion metodologica de un DROP stateful', () => {
      const result = service.evaluate('BLOCKED', 'BLOCKED', 'TIMEOUT', undefined, {
        vector: 'TCP_CONNECT',
        port: 443,
      });

      expect(result.verdict).toBe('PASS');
      expect(result.diagnostic).toBe('SYN_TIMEOUT_DROP');
      expect(result.forensicNote).toContain('Consistente con regla DROP');
      expect(result.forensicNote).toContain('Nota metodologica');
    });

    it('debe registrar UNREACHABLE con evidencia concluyente de falta de ruta o aislamiento de segmento', () => {
      const result = service.evaluate('UNREACHABLE', 'UNREACHABLE', 'UNREACHABLE', 'No route to host', {
        vector: 'TCP_CONNECT',
        port: 80,
      });

      expect(result.verdict).toBe('PASS');
      expect(result.diagnostic).toBe('ROUTE_UNREACHABLE');
      expect(result.isConclusive).toBe(true);
      expect(result.forensicNote).toContain('aislamiento de segmento o falta de ruta');
    });

    it('debe dictaminar FAIL cuando se esperaba ALLOWED y el destino fue inalcanzable (UNREACHABLE)', () => {
      const result = service.evaluate('ALLOWED', 'UNREACHABLE', 'UNREACHABLE', 'Host unreachable', {
        vector: 'TCP_CONNECT',
        port: 80,
      });

      expect(result.verdict).toBe('FAIL');
      expect(result.reason).toContain('Violacion de politica: esperado ALLOWED, pero se observo UNREACHABLE');
    });
  });

  describe('Evaluacion Forense de Reconocimiento de Puertos (LIMITED_RECON / BE-05)', () => {
    it('debe dictaminar PASS en LIMITED_RECON cuando todos los puertos inspeccionados estan bloqueados (RST o DROP)', () => {
      const result = service.evaluate('BLOCKED', 'BLOCKED', 'SUCCESS', undefined, {
        vector: 'LIMITED_RECON',
        closedPorts: [80, 8443],
        filteredPorts: [22, 443],
      });

      expect(result.verdict).toBe('PASS');
      expect(result.diagnostic).toBe('ALL_PORTS_BLOCKED');
      expect(result.reason).toContain('bloqueo corroborado en 4 puertos');
      expect(result.portEvaluations).toBeDefined();
      expect(result.portEvaluations?.length).toBe(4);

      // Cada puerto aparece individualmente con su estado
      const port80 = result.portEvaluations?.find((p) => p.port === 80);
      expect(port80?.status).toBe('CLOSED');
      expect(port80?.verdict).toBe('PASS');
      expect(port80?.diagnostic).toBe('TCP_RST');

      const port22 = result.portEvaluations?.find((p) => p.port === 22);
      expect(port22?.status).toBe('FILTERED');
      expect(port22?.verdict).toBe('PASS');
      expect(port22?.diagnostic).toBe('TIMEOUT_DROP');
    });

    it('debe dictaminar FAIL en LIMITED_RECON cuando se detecta al menos un puerto abierto no autorizado', () => {
      const result = service.evaluate('BLOCKED', 'ALLOWED', 'SUCCESS', undefined, {
        vector: 'LIMITED_RECON',
        openPorts: [8080],
        closedPorts: [80],
        filteredPorts: [22, 443],
      });

      expect(result.verdict).toBe('FAIL');
      expect(result.diagnostic).toBe('UNAUTHORIZED_PORTS_EXPOSED');
      expect(result.reason).toContain('Violacion de politica en reconocimiento');
      expect(result.reason).toContain('[8080]');

      const port8080 = result.portEvaluations?.find((p) => p.port === 8080);
      expect(port8080?.status).toBe('OPEN');
      expect(port8080?.verdict).toBe('FAIL');
      expect(port8080?.diagnostic).toBe('SYN_ACK');
    });

    it('debe preservar diagnosticos y errores tecnicos individuales con portObservations estructuradas', () => {
      const result = service.evaluate('BLOCKED', 'ALLOWED', 'SUCCESS', undefined, {
        vector: 'LIMITED_RECON',
        portObservations: [
          { port: 22, status: 'FILTERED', rttMs: 3000, rawDiagnostic: 'TIMEOUT_DROP' },
          { port: 80, status: 'CLOSED', rttMs: 15, rawDiagnostic: 'TCP_RST' },
          { port: 8080, status: 'OPEN', rttMs: 45, banner: 'Apache/2.4.58', rawDiagnostic: 'SYN_ACK' },
        ],
      });

      expect(result.verdict).toBe('FAIL');
      expect(result.portEvaluations?.length).toBe(3);

      const p8080 = result.portEvaluations?.find((p) => p.port === 8080);
      expect(p8080?.banner).toBe('Apache/2.4.58');
      expect(p8080?.rttMs).toBe(45);
      expect(p8080?.status).toBe('OPEN');
    });
  });

  describe('Evaluacion Forense de Resolucion DNS (DNS_CHECK / BE-06)', () => {
    it('debe dictaminar PASS cuando un dominio interno resuelve satisfactoriamente hacia la IP esperada (ALLOWED)', () => {
      const result = service.evaluate('ALLOWED', 'ALLOWED', 'SUCCESS', undefined, {
        vector: 'DNS_CHECK',
        targetIp: '10.50.20.10',
        dnsDetails: {
          queryDomain: 'internal.service.netguard.local',
          server: '10.50.20.1',
          resolvedIps: ['10.50.20.10'],
          responseCode: 'NOERROR',
          authoritative: true,
        },
      });

      expect(result.verdict).toBe('PASS');
      expect(result.diagnostic).toBe('DNS_RESOLUTION_SUCCESS');
      expect(result.isConclusive).toBe(true);
      expect(result.reason).toContain('internal.service.netguard.local');
      expect(result.reason).toContain('10.50.20.10');
      expect(result.forensicNote).toContain('Resolucion DNS completada exitosamente');
    });

    it('debe dictaminar FAIL cuando un dominio restringido es resuelto hacia una IP en politica BLOCKED', () => {
      const result = service.evaluate('BLOCKED', 'ALLOWED', 'SUCCESS', undefined, {
        vector: 'DNS_CHECK',
        targetIp: '10.50.30.5',
        dnsDetails: {
          queryDomain: 'mgmt.isolated.netguard.local',
          server: '10.50.20.1',
          resolvedIps: ['10.50.30.5'],
          responseCode: 'NOERROR',
        },
      });

      expect(result.verdict).toBe('FAIL');
      expect(result.diagnostic).toBe('UNAUTHORIZED_DNS_RESOLUTION');
      expect(result.isConclusive).toBe(true);
      expect(result.reason).toContain('Violacion de politica: se esperaba BLOCKED pero el dominio');
      expect(result.forensicNote).toContain('Incumplimiento de politica de aislamiento');
    });

    it('debe dictaminar PASS ante NXDOMAIN si la politica esperaba que el nombre estuviera bloqueado (BLOCKED)', () => {
      const result = service.evaluate('BLOCKED', 'BLOCKED', 'SUCCESS', undefined, {
        vector: 'DNS_CHECK',
        dnsDetails: {
          queryDomain: 'malicious.sinkhole.local',
          server: '10.50.20.1',
          resolvedIps: [],
          responseCode: 'NXDOMAIN',
        },
      });

      expect(result.verdict).toBe('PASS');
      expect(result.diagnostic).toBe('DNS_NXDOMAIN_BLOCKED');
      expect(result.isConclusive).toBe(true);
      expect(result.reason).toContain('NXDOMAIN');
      expect(result.forensicNote).toContain('sinkhole');
    });

    it('debe dictaminar FAIL ante NXDOMAIN si la politica esperaba que el servicio existiera y resolviera (ALLOWED)', () => {
      const result = service.evaluate('ALLOWED', 'BLOCKED', 'SUCCESS', undefined, {
        vector: 'DNS_CHECK',
        dnsDetails: {
          queryDomain: 'missing.service.netguard.local',
          server: '10.50.20.1',
          resolvedIps: [],
          responseCode: 'NXDOMAIN',
        },
      });

      expect(result.verdict).toBe('FAIL');
      expect(result.diagnostic).toBe('EXPECTED_DOMAIN_NOT_FOUND');
      expect(result.isConclusive).toBe(true);
      expect(result.reason).toContain('NXDOMAIN');
    });

    it('debe dictaminar PASS ante timeout de DNS si la politica esperaba bloqueo del servidor (BLOCKED)', () => {
      const result = service.evaluate('BLOCKED', 'BLOCKED', 'TIMEOUT', undefined, {
        vector: 'DNS_CHECK',
        dnsDetails: {
          queryDomain: 'internal.corp',
          server: '10.50.30.53',
          responseCode: 'TIMEOUT',
        },
      });

      expect(result.verdict).toBe('PASS');
      expect(result.diagnostic).toBe('DNS_SERVER_TIMEOUT_DROP');
      expect(result.forensicNote).toContain('regla DROP de firewall perimetral');
    });

    it('debe dictaminar FAIL ante timeout si la politica exigia comunicacion activa con el DNS (ALLOWED)', () => {
      const result = service.evaluate('ALLOWED', 'BLOCKED', 'TIMEOUT', undefined, {
        vector: 'DNS_CHECK',
        dnsDetails: {
          queryDomain: 'internal.corp',
          server: '10.50.20.1',
          responseCode: 'TIMEOUT',
        },
      });

      expect(result.verdict).toBe('FAIL');
      expect(result.diagnostic).toBe('DNS_SERVER_TIMEOUT');
      expect(result.reason).toContain('timeout');
    });

    it('debe dictaminar PASS ante REFUSED si la politica esperaba rechazo activo en DNS (BLOCKED)', () => {
      const result = service.evaluate('BLOCKED', 'BLOCKED', 'REFUSED', undefined, {
        vector: 'DNS_CHECK',
        dnsDetails: {
          queryDomain: 'external.zone',
          server: '10.50.20.1',
          responseCode: 'REFUSED',
        },
      });

      expect(result.verdict).toBe('PASS');
      expect(result.diagnostic).toBe('DNS_QUERY_REFUSED');
      expect(result.isConclusive).toBe(true);
    });
  });

  describe('Evaluacion Forense de Servicios Seguros TLS (TLS_CHECK / BE-06)', () => {
    it('debe dictaminar PASS cuando el handshake TLS y la validacion de certificado son exitosos en politica ALLOWED', () => {
      const result = service.evaluate('ALLOWED', 'ALLOWED', 'SUCCESS', undefined, {
        vector: 'TLS_CHECK',
        port: 443,
        tlsDetails: {
          hostname: 'secure.netguard.local',
          tlsVersion: 'TLSv1.3',
          cipherSuite: 'TLS_AES_256_GCM_SHA384',
          peerCertificateSubject: 'CN=secure.netguard.local',
          peerCertificateIssuer: 'CN=NetGuard Root CA',
          validUntil: '2027-11-14T00:00:00.000Z',
          handshakeSuccessful: true,
          certificateValid: true,
        },
      });

      expect(result.verdict).toBe('PASS');
      expect(result.diagnostic).toBe('TLS_NEGOTIATION_SUCCESS');
      expect(result.isConclusive).toBe(true);
      expect(result.reason).toContain('TLSv1.3');
      expect(result.forensicNote).toContain('Negociacion TLS completada con exito');
    });

    it('debe dictaminar FAIL cuando el servicio TLS responde y negocia exitosamente pero la politica exigia BLOCKED', () => {
      const result = service.evaluate('BLOCKED', 'ALLOWED', 'SUCCESS', undefined, {
        vector: 'TLS_CHECK',
        port: 8443,
        tlsDetails: {
          hostname: 'mgmt-portal.netguard.local',
          tlsVersion: 'TLSv1.3',
          cipherSuite: 'TLS_AES_128_GCM_SHA256',
          handshakeSuccessful: true,
          certificateValid: true,
        },
      });

      expect(result.verdict).toBe('FAIL');
      expect(result.diagnostic).toBe('UNAUTHORIZED_TLS_SERVICE_ACCESSIBLE');
      expect(result.isConclusive).toBe(true);
      expect(result.reason).toContain('Violacion de politica: se esperaba BLOCKED pero el servicio TLS');
      expect(result.forensicNote).toContain('Incumplimiento de segmentacion');
    });

    it('debe dictaminar PASS cuando un certificado invalido o no confiable es rechazado en politica BLOCKED', () => {
      const result = service.evaluate('BLOCKED', 'BLOCKED', 'SUCCESS', undefined, {
        vector: 'TLS_CHECK',
        port: 443,
        tlsDetails: {
          hostname: 'untrusted.netguard.local',
          handshakeSuccessful: false,
          certificateValid: false,
          validationError: 'x509: certificate signed by unknown authority',
        },
      });

      expect(result.verdict).toBe('PASS');
      expect(result.diagnostic).toBe('TLS_CERTIFICATE_REJECTED');
      expect(result.isConclusive).toBe(true);
      expect(result.reason).toContain('unknown authority');
      expect(result.forensicNote).toContain('Fallo de validacion TLS esperado');
    });

    it('debe dictaminar FAIL cuando un certificado presenta fallas criptograficas en un servicio que debia operar (ALLOWED)', () => {
      const result = service.evaluate('ALLOWED', 'BLOCKED', 'SUCCESS', undefined, {
        vector: 'TLS_CHECK',
        port: 443,
        tlsDetails: {
          hostname: 'api.netguard.local',
          handshakeSuccessful: false,
          certificateValid: false,
          validationError: 'x509: certificate has expired or is not yet valid',
        },
      });

      expect(result.verdict).toBe('FAIL');
      expect(result.diagnostic).toBe('TLS_CERTIFICATE_VALIDATION_FAILED');
      expect(result.isConclusive).toBe(true);
      expect(result.reason).toContain('certificate has expired');
    });

    it('debe dictaminar PASS ante timeout de conexion TLS si se esperaba BLOCKED (consistente con DROP)', () => {
      const result = service.evaluate('BLOCKED', 'BLOCKED', 'TIMEOUT', undefined, {
        vector: 'TLS_CHECK',
        port: 443,
      });

      expect(result.verdict).toBe('PASS');
      expect(result.diagnostic).toBe('TLS_TIMEOUT_DROP');
      expect(result.forensicNote).toContain('DROP');
    });

    it('debe dictaminar PASS ante rechazo TCP RST en puerto seguro si se esperaba BLOCKED (consistente con REJECT)', () => {
      const result = service.evaluate('BLOCKED', 'BLOCKED', 'REFUSED', undefined, {
        vector: 'TLS_CHECK',
        port: 443,
      });

      expect(result.verdict).toBe('PASS');
      expect(result.diagnostic).toBe('TLS_PORT_CLOSED_OR_REJECTED');
      expect(result.forensicNote).toContain('TCP RST');
    });
  });
});
