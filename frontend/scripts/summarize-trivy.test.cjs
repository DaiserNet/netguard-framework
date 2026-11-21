'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { summarize } = require('./summarize-trivy.cjs');

test('muestra paquete, CVE y versión corregida sin contar severidades menores', () => {
  const output = summarize({ Metadata: { ImageID: 'sha256:test' }, Results: [{ Target: 'Alpine', Vulnerabilities: [
    { Severity: 'HIGH', VulnerabilityID: 'CVE-TEST', PkgName: 'nginx', InstalledVersion: 'old', FixedVersion: 'fixed' },
    { Severity: 'LOW', VulnerabilityID: 'CVE-LOW' },
  ] }] });
  assert.match(output, /HIGH CVE-TEST: nginx old; corregida=fixed/);
  assert.match(output, /vulnerabilidades HIGH\/CRITICAL=1/);
  assert.doesNotMatch(output, /CVE-LOW/);
});

test('identifica un secreto sin imprimir su valor ni contexto', () => {
  const output = summarize({ Results: [{ Target: 'config.env', Secrets: [{ Severity: 'CRITICAL', RuleID: 'private-key', StartLine: 10, Match: 'PRIVATE-SECRET-VALUE', Code: { Lines: ['SENSITIVE-CONTEXT'] } }] }] });
  assert.match(output, /archivo=config.env; línea=10/);
  assert.match(output, /secretos HIGH\/CRITICAL=1/);
  assert.doesNotMatch(output, /PRIVATE-SECRET-VALUE|SENSITIVE-CONTEXT/);
});

test('responde a un informe limpio y rechaza uno inválido', () => {
  assert.match(summarize({ Results: [{}] }), /vulnerabilidades HIGH\/CRITICAL=0; secretos HIGH\/CRITICAL=0/);
  assert.throws(() => summarize({}), /sin Results/);
});
