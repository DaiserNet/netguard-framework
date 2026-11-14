'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { readReleaseContext } = require('./publish-ghcr-release.cjs');

function fixture() {
  return {
    GITHUB_ACTIONS: 'true',
    GITHUB_REPOSITORY: 'DaiserNet/netguard-framework',
    GITHUB_EVENT_NAME: 'push',
    GITHUB_REF_TYPE: 'tag',
    GITHUB_REF: 'refs/tags/v0.1.0',
    NETGUARD_RELEASE_VALIDATION_RESULT: 'success',
    NETGUARD_RELEASE_MODE: 'tag',
    NETGUARD_RELEASE_TAG: 'v0.1.0',
    NETGUARD_RELEASE_SHA: 'a'.repeat(40),
    NETGUARD_RELEASE_BACKEND_IMAGE_ID: `sha256:${'b'.repeat(64)}`,
    NETGUARD_RELEASE_FRONTEND_IMAGE_ID: `sha256:${'c'.repeat(64)}`,
    NETGUARD_EXPECTED_BACKEND: `sha256:${'b'.repeat(64)}`,
    NETGUARD_EXPECTED_FRONTEND: `sha256:${'c'.repeat(64)}`,
    NETGUARD_RELEASE_CI_RUN_ID: '43545074161',
    NETGUARD_RELEASE_CI_RUN_ATTEMPT: '1',
    NETGUARD_RELEASE_ARTIFACT_ID: '14093702369',
    NETGUARD_RELEASE_ARTIFACT_NAME: 'tested-images-43545074161-1',
    NETGUARD_RELEASE_ARTIFACT_DIGEST: `sha256:${'d'.repeat(64)}`,
    GH_TOKEN: 'credential-for-test',
  };
}

test('valida el contexto y conserva la procedencia sin copiar credenciales', () => {
  const environment = fixture();
  const result = readReleaseContext(environment);

  assert.equal(result.context.repository, environment.GITHUB_REPOSITORY);
  assert.equal(result.context.ref, environment.GITHUB_REF);
  assert.equal(result.context.version, 'v0.1.0');
  assert.equal(result.context.sha, 'a'.repeat(40));
  assert.deepEqual(result.context.imageIds, {
    backend: environment.NETGUARD_EXPECTED_BACKEND,
    frontend: environment.NETGUARD_EXPECTED_FRONTEND,
  });
  assert.deepEqual(result.provenance, {
    ciRunId: '43545074161',
    ciRunAttempt: '1',
    artifactId: '14093702369',
    artifactName: 'tested-images-43545074161-1',
    artifactDigest: `sha256:${'d'.repeat(64)}`,
  });

  const serialized = JSON.stringify(result);
  assert(!serialized.includes(environment.GH_TOKEN));
  assert(!serialized.includes('GH_TOKEN'));
});

for (const [name, changes] of [
  ['ejecución local', { GITHUB_ACTIONS: 'false' }],
  ['ejecución manual', { GITHUB_EVENT_NAME: 'workflow_dispatch' }],
  ['otro repositorio', { GITHUB_REPOSITORY: 'otro/netguard-framework' }],
  ['validación fallida', { NETGUARD_RELEASE_VALIDATION_RESULT: 'failure' }],
  ['referencia de rama', { GITHUB_REF: 'refs/heads/main' }],
  ['versión con espacios', { NETGUARD_RELEASE_TAG: 'v0.1.0 ' }],
  ['SHA abreviado', { NETGUARD_RELEASE_SHA: 'a'.repeat(7) }],
  ['backend distinto', {
    NETGUARD_EXPECTED_BACKEND: `sha256:${'e'.repeat(64)}`,
  }],
  ['frontend intercambiado', {
    NETGUARD_RELEASE_FRONTEND_IMAGE_ID: `sha256:${'b'.repeat(64)}`,
  }],
  ['aprobación de imagen ausente', { NETGUARD_EXPECTED_FRONTEND: undefined }],
  ['ID de CI inválido', { NETGUARD_RELEASE_CI_RUN_ID: '0' }],
  ['intento inválido', { NETGUARD_RELEASE_CI_RUN_ATTEMPT: '01' }],
  ['ID de artefacto inválido', { NETGUARD_RELEASE_ARTIFACT_ID: 'incorrecto' }],
  ['artefacto de otro intento', {
    NETGUARD_RELEASE_ARTIFACT_NAME: 'tested-images-43545074161-2',
  }],
  ['digest inválido', { NETGUARD_RELEASE_ARTIFACT_DIGEST: 'sha256:incorrecto' }],
  ['campo multilínea', { NETGUARD_RELEASE_ARTIFACT_NAME: 'incorrecto\nvalor' }],
]) {
  test(`bloquea ${name}`, () => {
    assert.throws(() => readReleaseContext({ ...fixture(), ...changes }));
  });
}