'use strict';

const assert = require('node:assert/strict');

function text(value, label) {
  assert.equal(typeof value, 'string', `${label}: debe ser texto.`);
  assert(!/[\r\n]/.test(value), `${label}: contiene saltos de línea.`);
  return value;
}

function positiveInteger(value, label) {
  assert(
    Number.isSafeInteger(value) && value > 0,
    `Identificador inválido: ${label}`,
  );
}

function one(items, predicate, label) {
  assert(Array.isArray(items), `Falta la lista: ${label}`);
  const matches = items.filter(predicate);
  assert.equal(matches.length, 1, `Debe existir exactamente uno: ${label}`);
  return matches[0];
}

function succeeded(item, label) {
  assert.equal(item.status, 'completed', `${label}: ejecución incompleta`);
  assert.equal(item.conclusion, 'success', `${label}: resultado no aprobado`);
}

function validateVersion(tag) {
  text(tag, 'versión');
  assert(tag.length <= 128, 'La versión supera el límite permitido.');
  assert.match(
    tag,
    /^v(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/,
    'Se requiere una versión vX.Y.Z sin ceros iniciales.',
  );
  return tag;
}

function selectLatestRun(runs) {
  assert(Array.isArray(runs) && runs.length > 0, 'No existe CI candidata.');
  for (const run of runs) {
    positiveInteger(run.id, 'run.id');
    positiveInteger(run.run_number, 'run.run_number');
  }

  const latestNumber = Math.max(...runs.map(run => run.run_number));
  return one(
    runs,
    run => run.run_number === latestNumber,
    'CI más reciente del SHA',
  );
}

function validateReleaseEvidence({
  tag, sha, repository, workflow, comparison, run, jobs, artifacts,
}) {
  validateVersion(tag);
  text(sha, 'SHA');
  text(repository, 'repositorio');
  assert.match(sha, /^[a-f0-9]{40}$/, 'SHA de release inválido.');
  assert.match(repository, /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/);

  assert.equal(workflow.path, '.github/workflows/ci.yml');
  assert.equal(workflow.state, 'active');
  positiveInteger(workflow.id, 'workflow.id');

  // La comparación debe ser SHA...main.
  assert.equal(comparison.base_commit?.sha, sha);
  assert.equal(
    comparison.merge_base_commit?.sha,
    sha,
    'El commit no pertenece a la historia actual de main.',
  );
  assert(
    ['ahead', 'identical'].includes(comparison.status),
    'El commit no está integrado en main.',
  );

  positiveInteger(run.id, 'run.id');
  positiveInteger(run.run_attempt, 'run.run_attempt');
  positiveInteger(run.repository?.id, 'repository.id');
  assert.equal(run.workflow_id, workflow.id);
  assert.equal(run.repository.full_name, repository);
  assert.equal(run.head_repository?.id, run.repository.id);
  assert.equal(run.head_repository?.full_name, repository);
  assert.equal(run.event, 'push');
  assert.equal(run.head_branch, 'main');
  assert.equal(run.head_sha, sha);
  succeeded(run, 'CI seleccionada');

  assert(Array.isArray(jobs) && jobs.length > 0, 'No hay jobs verificables.');
  for (const job of jobs) {
    assert.equal(job.run_id, run.id);
    assert.equal(job.head_sha, sha);
    succeeded(job, `Job ${job.name}`);
  }

  for (const name of [
    'Calidad del backend',
    'Calidad del frontend',
    'Integración del backend',
    'Construcción y smoke de imágenes',
    'Control final de CI',
  ]) {
    one(jobs, job => job.name === name, name);
  }

  for (const component of ['backend', 'frontend']) {
    const name = `Auditoría de dependencias (${component})`;
    one(
      jobs,
      job => job.name === name ||
        job.name === `Seguridad de dependencias / ${name}`,
      name,
    );
  }

  const imageJob = one(
    jobs,
    job => job.name === 'Construcción y smoke de imágenes',
    'job de imágenes',
  );
  for (const name of [
    'Construir imagen del backend',
    'Construir imagen del frontend',
    'Analizar imágenes con Trivy',
    'Guardar informes de Trivy',
    'Ejecutar smoke HTTP, WebSocket y autenticación',
    'Exportar imágenes verificadas',
    'Limpiar infraestructura y contexto smoke',
    'Guardar resultados del smoke de imágenes',
    'Guardar imágenes verificadas',
  ]) {
    succeeded(
      one(imageJob.steps, step => step.name === name, name),
      name,
    );
  }

  const backendJob = one(
    jobs,
    job => job.name === 'Calidad del backend',
    'job del backend',
  );
  succeeded(
    one(
      backendJob.steps,
      step => step.name === 'Probar controles del release',
      'pruebas del release en CI',
    ),
    'pruebas del release en CI',
  );

  const gate = one(
    jobs,
    job => job.name === 'Control final de CI',
    'gate',
  );
  succeeded(
    one(
      gate.steps,
      step => step.name === 'Exigir éxito de todos los controles',
      'paso del gate',
    ),
    'paso del gate',
  );

  const artifactName = `tested-images-${run.id}-${run.run_attempt}`;
  const artifact = one(
    artifacts,
    item => item.name === artifactName,
    artifactName,
  );
  positiveInteger(artifact.id, 'artifact.id');
  positiveInteger(artifact.size_in_bytes, 'artifact.size_in_bytes');
  assert.equal(artifact.expired, false, 'El artefacto expiró.');
  assert(
    Date.parse(artifact.expires_at) > Date.now(),
    'La fecha de expiración del artefacto no es válida.',
  );
  assert.match(
    text(artifact.digest, 'digest del artefacto'),
    /^sha256:[a-f0-9]{64}$/,
  );
  assert.equal(artifact.workflow_run?.id, run.id);
  assert.equal(artifact.workflow_run?.head_sha, sha);
  assert.equal(artifact.workflow_run?.head_branch, 'main');
  assert.equal(artifact.workflow_run?.repository_id, run.repository.id);
  assert.equal(artifact.workflow_run?.head_repository_id, run.repository.id);

  return {
    schemaVersion: 1,
    version: tag,
    repository,
    sha,
    ciRunId: String(run.id),
    ciRunAttempt: String(run.run_attempt),
    artifactId: String(artifact.id),
    artifactName,
    artifactDigest: artifact.digest,
  };
}

module.exports = {
  validateVersion,
  selectLatestRun,
  validateReleaseEvidence,
};