'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const {
  validateVersion,
  selectLatestRun,
  validateReleaseEvidence,
} = require('./release-policy.cjs');

async function collectReleaseEvidence({
  repository, sha, tag, token, fetchImpl = fetch,
}) {
  validateVersion(tag);
  assert.equal(typeof repository, 'string');
  assert.match(repository, /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/);
  assert(!/[\r\n]/.test(repository));
  assert(repository.split('/').every(part => part !== '.' && part !== '..'));
  assert.match(sha, /^[a-f0-9]{40}$/);
  assert.equal(sha.length, 40);
  assert(
    typeof token === 'string' && token.length > 0 && !/[\r\n]/.test(token),
    'Falta una credencial válida para consultar GitHub.',
  );

  const prefix = '/repos/' +
    repository.split('/').map(encodeURIComponent).join('/');

  async function api(route) {
    const response = await fetchImpl(
      `https://api.github.com${prefix}${route}`,
      {
        method: 'GET',
        redirect: 'error',
        signal: AbortSignal.timeout(30000),
        headers: {
          Accept: 'application/vnd.github+json',
          Authorization: `Bearer ${token}`,
          'X-GitHub-Api-Version': '2026-03-10',
          'User-Agent': 'netguard-release-validator',
        },
      },
    );

    assert(
      response.ok,
      `GitHub API respondió HTTP ${response.status}: ${route}`,
    );
    return response.json();
  }

  async function list(route, field, filters = {}) {
    const items = [];
    let expected;

    for (let page = 1; page <= 10; page++) {
      const query = new URLSearchParams({
        ...filters,
        per_page: '100',
        page: String(page),
      });
      const data = await api(`${route}?${query}`);

      assert(
        Number.isSafeInteger(data.total_count) && data.total_count >= 0,
        `Recuento inválido: ${route}`,
      );
      assert(Array.isArray(data[field]), `Respuesta inválida: ${route}`);
      assert(data.total_count <= 1000, `Listado demasiado grande: ${route}`);
      assert(data[field].length <= 100, `Página inválida: ${route}`);

      if (expected === undefined) expected = data.total_count;
      assert.equal(
        data.total_count,
        expected,
        `El listado cambió durante la consulta: ${route}`,
      );

      items.push(...data[field]);
      assert(items.length <= expected, `Recuento inconsistente: ${route}`);
      if (items.length === expected) return items;
      assert(data[field].length > 0, `Paginación incompleta: ${route}`);
    }

    throw new Error(`No se pudo completar la paginación: ${route}`);
  }

  const workflow = await api('/actions/workflows/ci.yml');
  assert(Number.isSafeInteger(workflow.id) && workflow.id > 0);
  assert.equal(workflow.path, '.github/workflows/ci.yml');
  assert.equal(workflow.state, 'active');

  const comparison = await api(`/compare/${sha}...main?per_page=1`);
  const runsRoute = `/actions/workflows/${workflow.id}/runs`;
  const filters = { branch: 'main', event: 'push', head_sha: sha };

  // No filtrar por success: la CI más reciente también puede haber fallado.
  const selected = selectLatestRun(
    await list(runsRoute, 'workflow_runs', filters),
  );
  const run = await api(`/actions/runs/${selected.id}`);

  assert.equal(run.id, selected.id);
  assert(
    Number.isSafeInteger(run.run_attempt) && run.run_attempt > 0,
    'Intento de CI inválido.',
  );
  assert.equal(run.status, 'completed', 'La CI todavía no ha terminado.');
  assert.equal(run.conclusion, 'success', 'La CI más reciente no fue aprobada.');

  const jobs = await list(
    `/actions/runs/${run.id}/attempts/${run.run_attempt}/jobs`,
    'jobs',
  );
  const artifacts = await list(
    `/actions/runs/${run.id}/artifacts`,
    'artifacts',
  );

  // Detectar otra ejecución o un rerun iniciado durante la consulta.
  const latestNow = selectLatestRun(
    await list(runsRoute, 'workflow_runs', filters),
  );
  assert.equal(
    latestNow.id,
    run.id,
    'Apareció una CI más reciente durante la validación.',
  );

  const confirmed = await api(`/actions/runs/${run.id}`);
  assert.equal(
    confirmed.run_attempt,
    run.run_attempt,
    'El intento de CI cambió durante la validación.',
  );

  return validateReleaseEvidence({
    tag,
    sha,
    repository,
    workflow,
    comparison,
    run: confirmed,
    jobs,
    artifacts,
  });
}

function required(name) {
  const value = process.env[name];
  assert(value && !/[\r\n]/.test(value), `Variable inválida: ${name}`);
  return value;
}

async function main() {
  const result = await collectReleaseEvidence({
    repository: required('GITHUB_REPOSITORY'),
    sha: required('NETGUARD_RELEASE_SHA'),
    tag: required('NETGUARD_RELEASE_TAG'),
    token: required('GH_TOKEN'),
  });

  if (process.env.GITHUB_ACTIONS === 'true') {
    const outputFile = required('GITHUB_OUTPUT');
    const stat = fs.lstatSync(outputFile);
    assert(
      stat.isFile() &&
        !stat.isSymbolicLink() &&
        typeof process.getuid === 'function' &&
        stat.uid === process.getuid(),
      'GITHUB_OUTPUT debe ser un archivo propio y verificable.',
    );

    const outputs = {
      version: result.version,
      sha: result.sha,
      ci_run_id: result.ciRunId,
      ci_run_attempt: result.ciRunAttempt,
      artifact_id: result.artifactId,
      artifact_name: result.artifactName,
      artifact_digest: result.artifactDigest,
    };

    fs.appendFileSync(
      outputFile,
      Object.entries(outputs)
        .map(([name, value]) => `${name}=${value}\n`)
        .join(''),
    );
  }

  console.log(JSON.stringify(result, null, 2));
}

module.exports = { collectReleaseEvidence };

if (require.main === module) {
  main().catch(error => {
    console.error('Validación de CI para release fallida: ' + error.message);
    process.exitCode = 1;
  });
}