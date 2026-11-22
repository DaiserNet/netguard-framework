/**
 * NetGuard: Script de Verificacion y Suite de Pruebas de Contratos JSON Schema
 *
 * Valida los esquemas de comunicacion formal para sondas heterogeneas (NG-Micro / NG-Edge)
 * contra fixtures representativos de datos validos e invalidos.
 */

const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const CONTRACTS_DIR = path.join(ROOT, 'contracts');

// Resolver Ajv desde backend/node_modules
let Ajv;
let addFormats;
try {
  Ajv = require(path.join(ROOT, 'backend', 'node_modules', 'ajv'));
  addFormats = require(path.join(ROOT, 'backend', 'node_modules', 'ajv-formats'));
} catch (e) {
  try {
    Ajv = require('ajv');
    addFormats = require('ajv-formats');
  } catch (err) {
    console.error('Error: No se encontro el paquete ajv / ajv-formats en el workspace.');
    console.error(err.message);
    process.exit(1);
  }
}

const ajv = new Ajv({
  allErrors: true,
  strict: false,
});
addFormats(ajv);

function readJson(relativePath) {
  const fullPath = path.join(CONTRACTS_DIR, relativePath);
  if (!fs.existsSync(fullPath)) {
    throw new Error(`Archivo no encontrado: ${fullPath}`);
  }
  return JSON.parse(fs.readFileSync(fullPath, 'utf8'));
}

const testSuite = [
  {
    name: 'Registro de Sondas (Register Schema)',
    schemaPath: 'nodes/register.schema.json',
    cases: [
      { file: 'fixtures/nodes/register.esp32.valid.json', shouldPass: true, label: 'ESP32 (NG-Micro) Registro Valido' },
      { file: 'fixtures/nodes/register.orangepi.valid.json', shouldPass: true, label: 'Orange Pi (NG-Edge) Registro Valido' },
      { file: 'fixtures/nodes/register.invalid.json', shouldPass: false, label: 'Payload Defectuoso Rechazado Correctamente' },
    ],
  },
  {
    name: 'Keep-alive y Salud (Heartbeat Schema)',
    schemaPath: 'nodes/heartbeat.schema.json',
    cases: [
      { file: 'fixtures/nodes/heartbeat.esp32.valid.json', shouldPass: true, label: 'ESP32 Heartbeat Valido (Heap metrics)' },
      { file: 'fixtures/nodes/heartbeat.orangepi.valid.json', shouldPass: true, label: 'Orange Pi Heartbeat Valido (CPU/RAM metrics)' },
      { file: 'fixtures/nodes/heartbeat.invalid.json', shouldPass: false, label: 'Heartbeat Corrupto Rechazado Correctamente' },
    ],
  },
  {
    name: 'Despacho de Comandos (Audit Command Schema)',
    schemaPath: 'commands/audit-command.schema.json',
    cases: [
      { file: 'fixtures/commands/command.tcp-connect.valid.json', shouldPass: true, label: 'Comando TCP_CONNECT Valido' },
      { file: 'fixtures/commands/command.recon.valid.json', shouldPass: true, label: 'Comando LIMITED_RECON Valido' },
      { file: 'fixtures/commands/command.dns-check.valid.json', shouldPass: true, label: 'Comando DNS_CHECK Valido' },
      { file: 'fixtures/commands/command.tls-check.valid.json', shouldPass: true, label: 'Comando TLS_CHECK Valido' },
      { file: 'fixtures/commands/command.pcap.valid.json', shouldPass: true, label: 'Comando PCAP Capture Valido' },
      { file: 'fixtures/commands/command.invalid.json', shouldPass: false, label: 'Comando Malformado Rechazado Correctamente' },
    ],
  },
  {
    name: 'Comandos NG-Edge EDGE-04 a EDGE-08',
    schemaPath: 'commands/edge-audit-command.schema.json',
    cases: [
      { file: 'fixtures/commands/command.tcp-connect.valid.json', shouldPass: true, label: 'Edge TCP con metadatos' },
      { file: 'fixtures/commands/command.recon.valid.json', shouldPass: true, label: 'Edge Recon con metadatos' },
      { file: 'fixtures/commands/command.dns-check.valid.json', shouldPass: true, label: 'Edge DNS A con metadatos' },
      { file: 'fixtures/commands/command.tls-check.valid.json', shouldPass: true, label: 'Edge TLS con metadatos' },
      { file: 'fixtures/commands/command.edge-missing-metadata.invalid.json', shouldPass: false, label: 'Edge exige commandId' },
      { file: 'fixtures/commands/command.edge-insecure-tls.invalid.json', shouldPass: false, label: 'Edge impide desactivar TLS' },
      { file: 'fixtures/commands/command.pcap.valid.json', shouldPass: false, label: 'Edge no anuncia PCAP todavia' },
      { file: 'fixtures/commands/command.edge-recon-missing-ports.invalid.json', shouldPass: false, label: 'Recon exige lista explicita' },
      { file: 'fixtures/commands/command.edge-recon-empty-ports.invalid.json', shouldPass: false, label: 'Recon impide lista vacia' },
    ],
  },
  {
    name: 'Telemetria y Evidencias (Telemetry Schema)',
    schemaPath: 'telemetry/telemetry.schema.json',
    cases: [
      { file: 'fixtures/telemetry/telemetry.esp32.valid.json', shouldPass: true, label: 'Telemetria ESP32 Valida (rttMs)' },
      { file: 'fixtures/telemetry/telemetry.orangepi-recon.valid.json', shouldPass: true, label: 'Telemetria Recon Valida (open/closed ports)' },
      { file: 'fixtures/telemetry/telemetry.orangepi-dns.valid.json', shouldPass: true, label: 'Telemetria DNS Valida (resolved IPs)' },
      { file: 'fixtures/telemetry/telemetry.orangepi-tls.valid.json', shouldPass: true, label: 'Telemetria TLS Valida (cert details)' },
      { file: 'fixtures/telemetry/telemetry.orangepi-pcap.valid.json', shouldPass: true, label: 'Telemetria PCAP Valida (SHA-256 + storage)' },
      { file: 'fixtures/telemetry/telemetry.invalid.json', shouldPass: false, label: 'Telemetria Invalida Rechazada Correctamente' },
    ],
  },
];

function runVerification() {
  console.log('\n======================================================');
  console.log('  NetGuard: Suite de Verificacion de Contratos (BE-01)');
  console.log('======================================================\n');

  let totalTests = 0;
  let passedTests = 0;
  let failedTests = 0;

  for (const suite of testSuite) {
    console.log(`\n--- [Contrato] ${suite.name} ---`);
    const schema = readJson(suite.schemaPath);
    const validate = ajv.compile(schema);

    for (const testCase of suite.cases) {
      totalTests++;
      const payload = readJson(testCase.file);
      const isValid = validate(payload);

      if (testCase.shouldPass) {
        if (isValid) {
          passedTests++;
          console.log(`  âœ” [PASS] ${testCase.label}`);
        } else {
          failedTests++;
          console.error(`  âœ– [FAIL] ${testCase.label} (Se esperaba payload valido, pero fue rechazado)`);
          console.error('    Errores de validacion:', validate.errors);
        }
      } else {
        // Se esperaba rechazo
        if (!isValid) {
          passedTests++;
          console.log(`  âœ” [PASS] ${testCase.label} (Detectado y rechazado correctamente)`);
        } else {
          failedTests++;
          console.error(`  âœ– [FAIL] ${testCase.label} (Se esperaba rechazo, pero fue aceptado como valido)`);
        }
      }
    }
  }

  console.log('\n======================================================');
  console.log(`Resultados de Contratos: ${passedTests}/${totalTests} pruebas exitosas.`);

  // Optional integration artifacts generated by Go tests on netguard-edge-dev.
  const edgeArtifacts = process.env.NETGUARD_EDGE_TELEMETRY_DIR;
  if (edgeArtifacts) {
    const telemetrySchema = readJson('telemetry/telemetry.schema.json');
    const validateTelemetry = ajv.getSchema(telemetrySchema.$id);
    for (const name of ['tcp', 'recon', 'dns', 'nxdomain', 'tls']) {
      const payload = JSON.parse(fs.readFileSync(path.join(edgeArtifacts, `${name}.json`), 'utf8'));
      if (!validateTelemetry(payload)) {
        failedTests++;
        console.error(`[FAIL] Observacion Edge real: ${name}`, validateTelemetry.errors);
      } else {
        console.log(`[PASS] Observacion Edge real: ${name}`);
      }
    }
  }
  if (failedTests > 0) {
    console.error(`Se detectaron ${failedTests} regresiones en los contratos.`);
    console.log('======================================================\n');
    process.exit(1);
  } else {
    console.log('Todos los contratos JSON Schema y fixtures cumplen con BE-01.');
    console.log('======================================================\n');
  }
}

runVerification();
