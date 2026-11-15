'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { resolveReleaseTag } = require('./resolve-release-tag.cjs');

const COMMIT = 'c'.repeat(40);
const TAG = 'a'.repeat(40);
const OTHER = 'b'.repeat(40);
const BASE = 'https://api.github.com/repos/DaiserNet/netguard-framework';
const REF_ROUTE = '/git/ref/tags/v0.1.0';

function reference(type, sha) {
  return { ref: 'refs/tags/v0.1.0', object: { type, sha } };
}

function annotated(sha, type, target) {
  return { sha, object: { type, sha: target } };
}

function scenario(documents) {
  const pending = [...documents];
  const calls = [];

  async function fetchImpl(url, options) {
    calls.push({ url, options });
    assert(pending.length > 0, 'Consulta inesperada.');
    const document = pending.shift();
    if (typeof document === 'function') return document();

    return {
      ok: true,
      status: 200,
      json: async () => structuredClone(document),
    };
  }

  return {
    calls,
    resolve: (overrides = {}) => resolveReleaseTag({
      repository: 'DaiserNet/netguard-framework',
      version: 'v0.1.0',
      token: 'fixture-token',
      fetchImpl,
      ...overrides,
    }),
  };
}

function tagChain(depth) {
  const ids = Array.from(
    { length: depth },
    (_, i) => (i + 1).toString(16).padStart(40, '0'),
  );
  return [
    reference('tag', ids[0]),
    ...ids.map((id, i) => annotated(
      id,
      i + 1 < depth ? 'tag' : 'commit',
      ids[i + 1] ?? COMMIT,
    )),
    reference('tag', ids[0]),
  ];
}

test('resuelve un tag ligero y confirma su referencia', async () => {
  const s = scenario([
    reference('commit', COMMIT),
    reference('commit', COMMIT),
  ]);

  assert.equal(await s.resolve(), COMMIT);
  assert.deepEqual(
    s.calls.map(call => call.url),
    [BASE + REF_ROUTE, BASE + REF_ROUTE],
  );
});

test('resuelve un tag anotado sin confundir sus dos SHA', async () => {
  const s = scenario([
    reference('tag', TAG),
    annotated(TAG, 'commit', COMMIT),
    reference('tag', TAG),
  ]);

  assert.equal(await s.resolve(), COMMIT);
  assert.deepEqual(s.calls.map(call => call.url), [
    BASE + REF_ROUTE,
    BASE + '/git/tags/' + TAG,
    BASE + REF_ROUTE,
  ]);

  for (const { options } of s.calls) {
    assert.equal(options.method, 'GET');
    assert.equal(options.redirect, 'error');
    assert(options.signal instanceof AbortSignal);
    assert.equal(
      options.headers.Authorization,
      'Bearer fixture-token',
    );
    assert.equal(
      options.headers.Accept,
      'application/vnd.github+json',
    );
    assert.equal(
      options.headers['X-GitHub-Api-Version'],
      '2026-03-10',
    );
  }
});

test('resuelve tags anotados anidados', async () => {
  const s = scenario(tagChain(2));
  assert.equal(await s.resolve(), COMMIT);
  assert.equal(s.calls.length, 4);
});

test('admite exactamente ocho niveles de tags anotados', async () => {
  const s = scenario(tagChain(8));
  assert.equal(await s.resolve(), COMMIT);
  assert.equal(s.calls.length, 10);
});

test('rechaza más de ocho niveles', async () => {
  const s = scenario(tagChain(9));
  await assert.rejects(s.resolve(), /Demasiados niveles/);
  assert.equal(s.calls.length, 9);
});

test('rechaza ciclos entre objetos tag', async () => {
  const s = scenario([
    reference('tag', TAG),
    annotated(TAG, 'tag', OTHER),
    annotated(OTHER, 'tag', TAG),
  ]);
  await assert.rejects(s.resolve(), /Ciclo entre tags/);
  assert.equal(s.calls.length, 3);
});

test('rechaza referencias de otra rama o versión', async () => {
  for (const ref of ['refs/heads/v0.1.0', 'refs/tags/v0.1.1']) {
    const s = scenario([{
      ref,
      object: { type: 'commit', sha: COMMIT },
    }]);
    await assert.rejects(s.resolve(), /referencia diferente/);
  }
});

test('rechaza objetos Git y respuestas inválidas', async () => {
  for (const document of [
    null,
    [],
    { ref: 'refs/tags/v0.1.0', object: null },
    reference('tree', COMMIT),
    reference('blob', COMMIT),
    reference('commit', 'c'.repeat(39)),
    reference('commit', 'g'.repeat(40)),
    reference('commit', COMMIT + '\n'),
  ]) {
    const s = scenario([document]);
    await assert.rejects(s.resolve(), assert.AssertionError);
  }
});

test('rechaza un objeto anotado con SHA distinto', async () => {
  const s = scenario([
    reference('tag', TAG),
    annotated(OTHER, 'commit', COMMIT),
  ]);
  await assert.rejects(s.resolve(), /SHA solicitado/);
});

test('rechaza destinos inválidos dentro del tag anotado', async () => {
  for (const document of [
    null,
    [],
    { sha: TAG, object: null },
    annotated(TAG, 'tree', COMMIT),
    annotated(TAG, 'commit', 'invalid'),
  ]) {
    const s = scenario([reference('tag', TAG), document]);
    await assert.rejects(s.resolve(), assert.AssertionError);
  }
});

test('detecta cambios del tag durante la resolución', async () => {
  for (const finalReference of [
    reference('tag', OTHER),
    reference('commit', COMMIT),
  ]) {
    const s = scenario([
      reference('tag', TAG),
      annotated(TAG, 'commit', COMMIT),
      finalReference,
    ]);
    await assert.rejects(s.resolve(), /cambió durante la resolución/);
  }
});

test('construye sus rutas sin seguir URLs de la respuesta', async () => {
  const first = reference('tag', TAG);
  first.object.url = 'https://example.invalid/tag';
  const middle = annotated(TAG, 'commit', COMMIT);
  middle.object.url = 'https://example.invalid/commit';

  const s = scenario([first, middle, reference('tag', TAG)]);
  assert.equal(await s.resolve(), COMMIT);
  assert(s.calls.every(call => call.url.startsWith(BASE + '/git/')));
});

test('propaga errores HTTP en cualquiera de las consultas', async () => {
  for (const status of [301, 401, 403, 404, 422, 500]) {
    for (const position of [0, 1, 2]) {
      const documents = [
        reference('tag', TAG),
        annotated(TAG, 'commit', COMMIT),
        reference('tag', TAG),
      ];
      documents[position] = () => ({
        ok: false,
        status,
        json: async () => assert.fail('No debe aceptar ese cuerpo.'),
      });
      const s = scenario(documents);
      await assert.rejects(s.resolve(), new RegExp(`HTTP ${status}`));
      assert.equal(s.calls.length, position + 1);
    }
  }
});

test('propaga errores de red, timeout y JSON', async () => {
  for (const error of [
    new Error('network'),
    new DOMException('timeout', 'TimeoutError'),
    new SyntaxError('invalid JSON'),
  ]) {
    for (const position of [0, 1, 2]) {
      const documents = [
        reference('tag', TAG),
        annotated(TAG, 'commit', COMMIT),
        reference('tag', TAG),
      ];
      documents[position] = () => {
        if (error instanceof SyntaxError) {
          return {
            ok: true,
            status: 200,
            json: async () => { throw error; },
          };
        }
        throw error;
      };
      const s = scenario(documents);
      await assert.rejects(s.resolve(), actual => actual === error);
      assert.equal(s.calls.length, position + 1);
    }
  }
});

test('rechaza entradas inválidas antes de consultar GitHub', async () => {
  for (const overrides of [
    { repository: '../repo' },
    { repository: 'owner/..' },
    { repository: 'owner/repo\n' },
    { repository: 'owner/repo?query' },
    { version: '0.1.0' },
    { version: 'v01.1.0' },
    { token: '' },
    { token: 'token\ninjected' },
    { fetchImpl: null },
  ]) {
    const s = scenario([]);
    await assert.rejects(s.resolve(overrides), assert.AssertionError);
    assert.equal(s.calls.length, 0);
  }
});