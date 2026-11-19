import { EvaluationEngineService } from '../../src/modules/audits/evidence/evaluation-engine.service';

describe('EvaluationEngineService (NE-39 / HU-014)', () => {
  let service: EvaluationEngineService;

  beforeEach(() => {
    service = new EvaluationEngineService();
  });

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
