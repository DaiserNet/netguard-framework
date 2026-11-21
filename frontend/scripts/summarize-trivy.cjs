'use strict';

const fs = require('node:fs');

// Never log Secret.Match or the surrounding source content from a Trivy report.
function clean(value) {
  return String(value ?? '').replace(/[\r\n\t]/g, ' ');
}

function summarize(report) {
  if (!Array.isArray(report.Results)) throw new Error('Informe Trivy sin Results.');
  let vulnerabilities = 0;
  let secrets = 0;
  const lines = [`Imagen analizada: ${clean(report.Metadata?.ImageID)}`];
  for (const result of report.Results) {
    for (const item of result.Vulnerabilities ?? []) {
      if (!['HIGH', 'CRITICAL'].includes(item.Severity)) continue;
      vulnerabilities++;
      lines.push(
        `VULNERABILIDAD ${clean(item.Severity)} ${clean(item.VulnerabilityID)}: ` +
        `${clean(item.PkgName)} ${clean(item.InstalledVersion)}; ` +
        `corregida=${clean(item.FixedVersion) || 'sin versión corregida informada'}; ` +
        `destino=${clean(result.Target)}`,
      );
    }
    for (const item of result.Secrets ?? []) {
      if (!['HIGH', 'CRITICAL'].includes(item.Severity)) continue;
      secrets++;
      lines.push(
        `SECRETO ${clean(item.Severity)} regla=${clean(item.RuleID)}; ` +
        `archivo=${clean(result.Target)}; línea=${clean(item.StartLine)}. ` +
        'Contenido omitido.',
      );
    }
  }
  lines.push(`Resumen Trivy: vulnerabilidades HIGH/CRITICAL=${vulnerabilities}; secretos HIGH/CRITICAL=${secrets}.`);
  return lines.join('\n');
}

if (require.main === module) {
  try {
    if (process.argv.length !== 3) throw new Error('Uso: node summarize-trivy.cjs INFORME.json');
    process.stdout.write(summarize(JSON.parse(fs.readFileSync(process.argv[2], 'utf8'))) + '\n');
  } catch (error) {
    console.error('No se pudo resumir el informe Trivy: ' + error.message);
    process.exitCode = 1;
  }
}

module.exports = { summarize };
