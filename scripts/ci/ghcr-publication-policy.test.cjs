'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { createPublicationPlan } = require('./ghcr-publication-policy.cjs');

function fixture() {
  return {
    repository: 'DaiserNet/netguard-framework',
    validationResult: 'success',
    eventName: 'push',
    refType: 'tag',
    mode: 'tag',
    ref: 'refs/tags/v0.1.0',
    version: 'v0.1.0',
    sha: 'a'.repeat(40),
    imageIds: {
      backend: `sha256:${'b'.repeat(64)}`,
      frontend: `sha256:${'c'.repeat(64)}`,
    },
  };
}

test('genera referencias por versión, SHA completo y digest aprobado', () => {
  const context = fixture();
  const plan = createPublicationPlan(context);

  assert.equal(plan.version, context.version);
  assert.equal(plan.sha, context.sha);
  assert.deepEqual(Object.keys(plan.images).sort(), ['backend', 'frontend']);

  for (const component of ['backend', 'frontend']) {
    const repository = `ghcr.io/daisernet/netguard-framework-${component}`;

    assert.deepEqual(plan.images[component], {
      imageId: context.imageIds[component],
      versionRef: `${repository}:v0.1.0`,
      shaRef: `${repository}:sha-${context.sha}`,
      digestRef: `${repository}@${context.imageIds[component]}`,
    });
  }
});

const rejected = [
  ['ejecución manual', { eventName: 'workflow_dispatch' }],
  ['modo de validación', { mode: 'validation' }],
  ['referencia de rama', { refType: 'branch' }],
  ['referencia distinta de la versión', { ref: 'refs/tags/v0.2.0' }],
  ['otro repositorio', { repository: 'otro/netguard-framework' }],
  ['versión sin prefijo', { version: '0.1.0' }],
  ['SHA abreviado', { sha: 'a'.repeat(7) }],
  ['digest inválido', {
    imageIds: {
      backend: 'incorrecto',
      frontend: `sha256:${'c'.repeat(64)}`,
    },
  }],
  ['imagen ausente', {
    imageIds: { backend: `sha256:${'b'.repeat(64)}` },
  }],
  ['componente adicional', {
    imageIds: { ...fixture().imageIds, firmware: `sha256:${'d'.repeat(64)}` },
  }],
];

for (const result of ['failure', 'cancelled', 'skipped', '']) {
  rejected.push([
    `validación previa con resultado ${JSON.stringify(result)}`,
    { validationResult: result },
  ]);
}

for (const [name, changes] of rejected) {
  test(`bloquea ${name}`, () => {
    assert.throws(() => createPublicationPlan({ ...fixture(), ...changes }));
  });
}