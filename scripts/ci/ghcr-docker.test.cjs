'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { createPublicationPlan } = require('./ghcr-publication-policy.cjs');
const { createDockerOperations } = require('./ghcr-docker.cjs');

function context() {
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

function fixture() {
  const ctx = context();
  const calls = [];
  const responses = [];

  const io = createDockerOperations(ctx, async args => {
    const index = calls.length;
    calls.push(args);
    assert(index < responses.length, 'Comando Docker no esperado');

    const response = responses[index];
    if (response instanceof Error) throw response;
    return response;
  });

  const targets = Object.entries(createPublicationPlan(ctx).images)
    .flatMap(([component, image]) =>
      [image.versionRef, image.shaRef].map(ref => ({
        component, ref, imageId: image.imageId,
      })),
    );

  return { ctx, io, calls, responses, targets };
}

test('interpreta los metadatos de ambas imágenes aprobadas', async () => {
  const w = fixture();

  for (const [component, id] of Object.entries(w.ctx.imageIds)) {
    const metadata = {
      id,
      os: 'linux',
      architecture: 'amd64',
      user: component === 'backend' ? '65532:65532' : '101:101',
    };
    w.responses.push(JSON.stringify(metadata));

    assert.deepEqual(await w.io.inspectLocalImage(id), metadata);
    assert.deepEqual(
      w.calls.at(-1).slice(0, 3),
      ['image', 'inspect', '--format'],
    );
    assert.equal(w.calls.at(-1).at(-1), id);
  }

  assert.equal(w.calls.length, 2);
});

test('etiqueta y publica las cuatro referencias conservando el push completo', async () => {
  const w = fixture();

  for (const target of w.targets) {
    w.responses.push('', `${target.imageId}\n`, '');

    await w.io.tagImage(target.imageId, target.ref);
    await w.io.pushImage(target.ref);

    assert.deepEqual(w.calls.slice(-3), [
      ['image', 'tag', target.imageId, target.ref],
      ['image', 'inspect', '--format', '{{.Id}}', target.ref],
      ['image', 'push', target.ref],
    ]);
  }

  assert.equal(w.calls.length, 12);
});

test('rechaza imágenes ajenas antes de invocar Docker', async () => {
  const w = fixture();

  await assert.rejects(
    () => w.io.inspectLocalImage(`sha256:${'e'.repeat(64)}`),
    /Imagen fuera del plan/,
  );
  assert.deepEqual(w.calls, []);
});

for (const component of ['backend', 'frontend']) {
  test(`impide asignar otra imagen a una referencia de ${component}`, async () => {
    const w = fixture();
    const target = w.targets.find(item => item.component === component);
    const other = component === 'backend' ? 'frontend' : 'backend';

    await assert.rejects(
      () => w.io.tagImage(w.ctx.imageIds[other], target.ref),
      /corresponde a otra imagen/,
    );
    assert.deepEqual(w.calls, []);
  });
}

for (const ref of [
  'ghcr.io/otro/proyecto:v0.1.0',
  'ghcr.io/daisernet/netguard-framework-backend:latest',
]) {
  for (const operation of ['tagImage', 'pushImage']) {
    test(`bloquea ${operation} para ${ref}`, async () => {
      const w = fixture();
      const invoke = operation === 'tagImage'
        ? () => w.io.tagImage(w.ctx.imageIds.backend, ref)
        : () => w.io.pushImage(ref);

      await assert.rejects(invoke, /Referencia fuera del plan/);
      assert.deepEqual(w.calls, []);
    });
  }
}

for (const output of [
  `sha256:${'e'.repeat(64)}`,
  '',
  undefined,
]) {
  test(`bloquea el push si la inspección local devuelve ${String(output)}`, async () => {
    const w = fixture();
    const { ref } = w.targets[0];
    w.responses.push(output);

    await assert.rejects(() => w.io.pushImage(ref));
    assert.deepEqual(w.calls, [
      ['image', 'inspect', '--format', '{{.Id}}', ref],
    ]);
  });
}

for (const output of ['no-es-json', 'null', '[]', '42', undefined]) {
  test(`rechaza metadatos Docker inválidos: ${String(output)}`, async () => {
    const w = fixture();
    w.responses.push(output);

    await assert.rejects(
      () => w.io.inspectLocalImage(w.ctx.imageIds.backend),
    );
    assert.equal(w.calls.length, 1);
  });
}

for (const operation of ['inspectLocalImage', 'tagImage', 'pushImage']) {
  test(`propaga un fallo del ejecutor en ${operation}`, async () => {
    const w = fixture();
    const target = w.targets[0];
    const failure = new Error('Docker falló');

    if (operation === 'pushImage') {
      w.responses.push(target.imageId, failure);
    } else {
      w.responses.push(failure);
    }

    const invoke = operation === 'inspectLocalImage'
      ? () => w.io.inspectLocalImage(target.imageId)
      : operation === 'tagImage'
        ? () => w.io.tagImage(target.imageId, target.ref)
        : () => w.io.pushImage(target.ref);

    await assert.rejects(invoke, error => error === failure);
    assert.equal(w.calls.length, operation === 'pushImage' ? 2 : 1);
  });
}

test('rechaza contexto manual antes de ejecutar comandos', () => {
  let calls = 0;

  assert.throws(() => createDockerOperations(
    { ...context(), eventName: 'workflow_dispatch' },
    async () => { calls += 1; return ''; },
  ));

  assert.equal(calls, 0);
});