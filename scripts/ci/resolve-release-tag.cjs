'use strict';

const assert = require('node:assert/strict');
const { validateVersion } = require('./release-policy.cjs');

function record(value) {
  return value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value);
}

function gitObject(value) {
  assert(record(value), 'Objeto Git inválido.');
  assert(
    value.type === 'commit' || value.type === 'tag',
    'El tag debe resolver únicamente mediante tags y commits.',
  );
  assert.equal(typeof value.sha, 'string', 'SHA Git inválido.');
  assert.equal(value.sha.length, 40, 'Longitud de SHA Git inválida.');
  assert.match(value.sha, /^[a-f0-9]{40}$/, 'Formato de SHA Git inválido.');

  return { type: value.type, sha: value.sha };
}

async function resolveReleaseTag({
  repository, version, token, fetchImpl = fetch,
}) {
  validateVersion(version);
  assert.equal(typeof repository, 'string');
  assert.match(repository, /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/);
  assert(!/[\r\n]/.test(repository));
  assert(repository.split('/').every(part => part !== '.' && part !== '..'));
  assert(
    typeof token === 'string' &&
      token.length > 0 &&
      !/[\r\n]/.test(token),
    'Falta una credencial válida para consultar GitHub.',
  );
  assert.equal(typeof fetchImpl, 'function');

  const project = repository.split('/').map(encodeURIComponent).join('/');
  const base = `https://api.github.com/repos/${project}`;
  const referenceRoute = `/git/ref/tags/${encodeURIComponent(version)}`;

  async function api(route) {
    const response = await fetchImpl(`${base}${route}`, {
      method: 'GET',
      redirect: 'error',
      signal: AbortSignal.timeout(30000),
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'X-GitHub-Api-Version': '2026-03-10',
        'User-Agent': 'netguard-release-validator',
      },
    });

    assert(
      response.ok,
      `No se pudo resolver el tag: HTTP ${response.status}: ${route}`,
    );
    const document = await response.json();
    assert(record(document), 'Respuesta GitHub inválida.');
    return document;
  }

  async function readReference() {
    const reference = await api(referenceRoute);
    assert.equal(
      reference.ref,
      `refs/tags/${version}`,
      'GitHub devolvió una referencia diferente.',
    );
    return gitObject(reference.object);
  }

  const initial = await readReference();
  let object = initial;
  const visited = new Set();

  while (object.type === 'tag') {
    assert(visited.size < 8, 'Demasiados niveles de tags anotados.');
    assert(!visited.has(object.sha), 'Ciclo entre tags anotados.');
    visited.add(object.sha);

    const annotated = await api(`/git/tags/${object.sha}`);
    assert.equal(
      annotated.sha,
      object.sha,
      'El objeto anotado no corresponde al SHA solicitado.',
    );
    object = gitObject(annotated.object);
  }

  const confirmed = await readReference();
  assert.equal(
    confirmed.type,
    initial.type,
    'El tipo de referencia cambió durante la resolución.',
  );
  assert.equal(
    confirmed.sha,
    initial.sha,
    'El tag cambió durante la resolución.',
  );

  return object.sha;
}

module.exports = { resolveReleaseTag };