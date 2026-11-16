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
});
