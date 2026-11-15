import * as fs from 'node:fs';
import * as path from 'node:path';
import Ajv from 'ajv';
import addFormats from 'ajv-formats';

describe('Contratos de Comunicacion NG-Micro / NG-Edge (BE-01)', () => {
  let ajv: Ajv;
  const contractsRoot = path.resolve(__dirname, '../../../contracts');

  beforeAll(() => {
    ajv = new Ajv({ allErrors: true, strict: false });
    addFormats(ajv);
  });

  function readJson<T = Record<string, unknown>>(relativePath: string): T {
    const fullPath = path.join(contractsRoot, relativePath);
    expect(fs.existsSync(fullPath)).toBe(true);
    return JSON.parse(fs.readFileSync(fullPath, 'utf8')) as T;
  }

  describe('Esquema de Registro de Nodos (nodes/register.schema.json)', () => {
    let validate: ReturnType<Ajv['compile']>;

    beforeAll(() => {
      const schema = readJson('nodes/register.schema.json');
      validate = ajv.compile(schema);
    });

    it('debe aceptar payload valido de sonda ESP32 (NG-Micro)', () => {
      const payload = readJson('fixtures/nodes/register.esp32.valid.json');
      const valid = validate(payload);
      expect(valid).toBe(true);
      expect(validate.errors).toBeNull();
    });

    it('debe aceptar payload valido de sonda Orange Pi Zero 3 (NG-Edge) con capacidades avanzadas', () => {
      const payload = readJson('fixtures/nodes/register.orangepi.valid.json');
      const valid = validate(payload);
      expect(valid).toBe(true);
      expect(validate.errors).toBeNull();
    });

    it('debe rechazar payload corrupto sin identificadores o con IP invalida', () => {
      const payload = readJson('fixtures/nodes/register.invalid.json');
      const valid = validate(payload);
      expect(valid).toBe(false);
      expect(validate.errors?.length).toBeGreaterThan(0);
    });
  });

  describe('Esquema de Heartbeat y Keep-Alive (nodes/heartbeat.schema.json)', () => {
    let validate: ReturnType<Ajv['compile']>;

    beforeAll(() => {
      const schema = readJson('nodes/heartbeat.schema.json');
      validate = ajv.compile(schema);
    });

    it('debe aceptar heartbeat valido de sonda ESP32 con metricas de memoria libre', () => {
      const payload = readJson('fixtures/nodes/heartbeat.esp32.valid.json');
      const valid = validate(payload);
      expect(valid).toBe(true);
    });

    it('debe aceptar heartbeat valido de Orange Pi con metricas de CPU, RAM y temperatura', () => {
      const payload = readJson('fixtures/nodes/heartbeat.orangepi.valid.json');
      const valid = validate(payload);
      expect(valid).toBe(true);
    });

    it('debe rechazar heartbeat con estado desconocido o formato invalido', () => {
      const payload = readJson('fixtures/nodes/heartbeat.invalid.json');
      const valid = validate(payload);
      expect(valid).toBe(false);
    });
  });

  describe('Esquema de Despacho de Comandos (commands/audit-command.schema.json)', () => {
    let validate: ReturnType<Ajv['compile']>;

    beforeAll(() => {
      const schema = readJson('commands/audit-command.schema.json');
      validate = ajv.compile(schema);
    });

    it('debe validar comando TCP_CONNECT hacia puerto especifico', () => {
      const payload = readJson('fixtures/commands/command.tcp-connect.valid.json');
      expect(validate(payload)).toBe(true);
    });

    it('debe validar comando LIMITED_RECON con lista de puertos', () => {
      const payload = readJson('fixtures/commands/command.recon.valid.json');
      expect(validate(payload)).toBe(true);
    });

    it('debe validar comando DNS_CHECK con configuracion de dominio y tipo de registro', () => {
      const payload = readJson('fixtures/commands/command.dns-check.valid.json');
      expect(validate(payload)).toBe(true);
    });

    it('debe validar comando TLS_CHECK con nombre SNI de destino', () => {
      const payload = readJson('fixtures/commands/command.tls-check.valid.json');
      expect(validate(payload)).toBe(true);
    });

    it('debe validar comando PCAP con parametros de captura en interfaz de red', () => {
      const payload = readJson('fixtures/commands/command.pcap.valid.json');
      expect(validate(payload)).toBe(true);
    });

    it('debe rechazar comando con UUID invalido, timeout negativo o vector no reconocido', () => {
      const payload = readJson('fixtures/commands/command.invalid.json');
      expect(validate(payload)).toBe(false);
    });
  });

  describe('Esquema de Telemetria y Evidencias (telemetry/telemetry.schema.json)', () => {
    let validate: ReturnType<Ajv['compile']>;

    beforeAll(() => {
      const schema = readJson('telemetry/telemetry.schema.json');
      validate = ajv.compile(schema);
    });

    it('debe validar reporte de telemetria ESP32 con medicion de RTT', () => {
      const payload = readJson('fixtures/telemetry/telemetry.esp32.valid.json');
      expect(validate(payload)).toBe(true);
    });

    it('debe validar reporte de telemetria Recon con clasificacion de puertos (open/closed/filtered)', () => {
      const payload = readJson('fixtures/telemetry/telemetry.orangepi-recon.valid.json');
      expect(validate(payload)).toBe(true);
    });

    it('debe validar reporte DNS con resolucion de direcciones IP', () => {
      const payload = readJson('fixtures/telemetry/telemetry.orangepi-dns.valid.json');
      expect(validate(payload)).toBe(true);
    });

    it('debe validar reporte TLS con detalles del certificado y cipher suite', () => {
      const payload = readJson('fixtures/telemetry/telemetry.orangepi-tls.valid.json');
      expect(validate(payload)).toBe(true);
    });

    it('debe validar reporte PCAP con hash SHA-256 e informacion de almacenamiento', () => {
      const payload = readJson('fixtures/telemetry/telemetry.orangepi-pcap.valid.json');
      expect(validate(payload)).toBe(true);
    });

    it('debe rechazar telemetria con status corrupto y campos obligatorios ausentes', () => {
      const payload = readJson('fixtures/telemetry/telemetry.invalid.json');
      expect(validate(payload)).toBe(false);
    });
  });
});
