'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { createPublicationPlan } = require('./ghcr-publication-policy.cjs');
const { publishApprovedImages } = require('./ghcr-publication.cjs');

function fixture() {
  const context = {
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

  const locals = new Map();
  for (const [component, id] of Object.entries(context.imageIds)) {
    locals.set(id, {
      id,
      os: 'linux',
      architecture: 'amd64',
      user: component === 'backend' ? '65532:65532' : '101:101',
    });
  }

  const remote = new Map();
  const tagged = new Map();
  const calls = [];

  const io = {
    async inspectLocalImage(id) {
      calls.push(['local', id]);
      return locals.get(id);
    },
    async inspectRemoteDigest(ref) {
      calls.push(['remote', ref]);
      return remote.has(ref) ? remote.get(ref) : null;
    },
    async tagImage(id, ref) {
      calls.push(['tag', id, ref]);
      tagged.set(ref, id);
    },
    async pushImage(ref) {
      calls.push(['push', ref]);
      remote.set(ref, tagged.get(ref));
    },
  };

  const targets = Object.entries(createPublicationPlan(context).images)
    .flatMap(([component, image]) =>
      [image.versionRef, image.shaRef].map(ref => ({
        component, ref, imageId: image.imageId,
      })),
    );

  return { context, locals, remote, calls, io, targets };
}

function writes(world) {
  return world.calls.filter(([operation]) =>
    operation === 'tag' || operation === 'push',
  );
}

test('comprueba todos los destinos antes de publicar y permite reejecución', async () => {
  const w = fixture();
  const first = await publishApprovedImages(w.context, w.io);
  const firstWrite = w.calls.findIndex(([operation]) => operation === 'tag');
  const previous = w.calls.slice(0, firstWrite);

  assert.deepEqual(
    previous.filter(([operation]) => operation === 'local').map(call => call[1]),
    Object.values(w.context.imageIds),
  );
  assert.deepEqual(
    previous.filter(([operation]) => operation === 'remote').map(call => call[1]),
    w.targets.map(target => target.ref),
  );
  assert.deepEqual(
    first.publications,
    w.targets.map(({ component, ref, imageId }) => ({
      component, ref, digest: imageId, action: 'pushed',
    })),
  );

  w.calls.length = 0;
  const second = await publishApprovedImages(w.context, w.io);
  assert.deepEqual(writes(w), []);
  assert(second.publications.every(item => item.action === 'reused'));
  assert.deepEqual(
    second.publications.map(item => item.digest),
    w.targets.map(target => target.imageId),
  );
});

test('reanuda una publicación parcial conservando referencias correctas', async () => {
  const w = fixture();
  for (const target of w.targets.slice(0, 2)) {
    w.remote.set(target.ref, target.imageId);
  }

  const result = await publishApprovedImages(w.context, w.io);

  assert.deepEqual(
    w.calls.filter(([operation]) => operation === 'push').map(call => call[1]),
    w.targets.slice(2).map(target => target.ref),
  );
  assert.deepEqual(
    result.publications.map(item => item.action),
    ['reused', 'reused', 'pushed', 'pushed'],
  );
});

test('rechaza ejecución manual antes de llamar a Docker o al registro', async () => {
  const w = fixture();
  w.context.eventName = 'workflow_dispatch';

  await assert.rejects(() => publishApprovedImages(w.context, w.io));
  assert.deepEqual(w.calls, []);
});

for (const [field, value] of Object.entries({
  id: `sha256:${'d'.repeat(64)}`,
  os: 'windows',
  architecture: 'arm64',
  user: '0:0',
})) {
  test(`bloquea un ${field} local incorrecto en la segunda imagen`, async () => {
    const w = fixture();
    w.locals.get(w.context.imageIds.frontend)[field] = value;

    await assert.rejects(() => publishApprovedImages(w.context, w.io));
    assert.deepEqual(writes(w), []);
  });
}

test('detecta conflicto en el último destino antes del primer push', async () => {
  const w = fixture();
  w.remote.set(w.targets.at(-1).ref, `sha256:${'d'.repeat(64)}`);

  await assert.rejects(
    () => publishApprovedImages(w.context, w.io),
    /ya apunta a otra imagen/,
  );
  assert.deepEqual(writes(w), []);
});

for (const message of ['HTTP 401', 'HTTP 403', 'HTTP 500', 'ECONNRESET']) {
  test(`propaga ${message} durante la inspección sin publicar`, async () => {
    const w = fixture();
    const failure = new Error(message);
    w.io.inspectRemoteDigest = async () => { throw failure; };

    await assert.rejects(
      () => publishApprovedImages(w.context, w.io),
      error => error === failure,
    );
    assert.deepEqual(writes(w), []);
  });
}

for (const invalid of [undefined, 'digest-invalido']) {
  test(`rechaza respuesta remota ${String(invalid)}`, async () => {
    const w = fixture();
    w.remote.set(w.targets.at(-1).ref, invalid);

    await assert.rejects(
      () => publishApprovedImages(w.context, w.io),
      /Respuesta de registro inválida/,
    );
    assert.deepEqual(writes(w), []);
  });
}

for (const operation of ['tagImage', 'pushImage']) {
  test(`detiene las operaciones posteriores si falla ${operation}`, async () => {
    const w = fixture();
    const original = w.io[operation];
    w.io[operation] = async (...args) => {
      await original(...args);
      throw new Error('fallo simulado');
    };

    await assert.rejects(
      () => publishApprovedImages(w.context, w.io),
      /fallo simulado/,
    );
    assert.equal(w.calls.filter(([name]) => name === 'tag').length, 1);
    assert.equal(
      w.calls.filter(([name]) => name === 'push').length,
      operation === 'pushImage' ? 1 : 0,
    );
  });
}

for (const digest of [null, `sha256:${'d'.repeat(64)}`]) {
  test(`bloquea digest posterior al push ${String(digest)}`, async () => {
    const w = fixture();
    const original = w.io.pushImage;
    w.io.pushImage = async ref => {
      await original(ref);
      w.remote.set(ref, digest);
    };

    await assert.rejects(
      () => publishApprovedImages(w.context, w.io),
      /no conserva el digest aprobado/,
    );
    assert.equal(w.calls.filter(([name]) => name === 'push').length, 1);
  });
}