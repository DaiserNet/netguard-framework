'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { createHash } = require('node:crypto');
const { createGhcrRegistry } = require('./ghcr-registry.cjs');
const { inspect } = require('node:util');

const OCI_INDEX = 'application/vnd.oci.image.index.v1+json';
const REF = 'ghcr.io/daisernet/netguard-framework-backend:v0.1.0';
const RAW = JSON.stringify({
  schemaVersion: 2,
  mediaType: OCI_INDEX,
  manifests: [{
    mediaType: 'application/vnd.oci.image.manifest.v1+json',
    digest: `sha256:${'d'.repeat(64)}`,
    size: 123,
  }],
}, null, 2) + '\n';

function digest(body) {
  return `sha256:${createHash('sha256').update(body).digest('hex')}`;
}

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function image(body = RAW, headers = {}) {
  return new Response(body, {
    headers: {
      'content-type': OCI_INDEX,
      'docker-content-digest': digest(body),
      ...headers,
    },
  });
}

function auth() {
  return json({ token: 'registry-test' });
}

function fixture(responses) {
  const calls = [];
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

  const registry = createGhcrRegistry(context, {
    username: 'runner-test',
    token: 'credential-for-test',
    fetchImpl: async (url, options) => {
      const response = responses[calls.length];
      calls.push({ url, options });
      assert.notEqual(response, undefined, 'Consulta HTTP no esperada');
      if (response instanceof Error) throw response;
      return response();
    },
  });

  return { ...registry, calls };
}

test('autentica y verifica el digest de los bytes exactos recibidos', async () => {
  const w = fixture([auth, () => image()]);
  assert.equal(await w.inspectRemoteDigest(REF), digest(RAW));
  assert.equal(w.calls.length, 2);

  const tokenUrl = new URL(w.calls[0].url);
  assert.equal(tokenUrl.origin, 'https://ghcr.io');
  assert.equal(tokenUrl.pathname, '/token');
  assert.equal(tokenUrl.searchParams.get('service'), 'ghcr.io');
  assert.equal(
    tokenUrl.searchParams.get('scope'),
    'repository:daisernet/netguard-framework-backend:pull,push',
  );
  assert.equal(
    w.calls[0].options.headers.Authorization,
    `Basic ${Buffer.from('runner-test:credential-for-test').toString('base64')}`,
  );
  assert.equal(
    w.calls[1].url,
    'https://ghcr.io/v2/daisernet/netguard-framework-backend/manifests/v0.1.0',
  );
  assert.equal(w.calls[1].options.headers.Authorization, 'Bearer registry-test');
  assert.equal(w.calls[1].options.headers.Accept, OCI_INDEX);

  for (const call of w.calls) {
    assert.equal(new URL(call.url).origin, 'https://ghcr.io');
    assert.equal(call.options.method, 'GET');
    assert.equal(call.options.redirect, 'error');
    assert(call.options.signal instanceof AbortSignal);
    assert(!call.url.includes('credential-for-test'));
  }
});

for (const credentials of [
  { access_token: 'registry-test' },
  { token: 'registry-test', access_token: 'registry-test' },
]) {
  test(`acepta formato de token ${Object.keys(credentials).join('+')}`, async () => {
    const w = fixture([() => json(credentials), () => image()]);
    assert.equal(await w.inspectRemoteDigest(REF), digest(RAW));
    assert.equal(w.calls[1].options.headers.Authorization, 'Bearer registry-test');
  });
}

for (const ref of [
  'https://example.invalid/image',
  'ghcr.io/otro/proyecto:v0.1.0',
  'ghcr.io/daisernet/netguard-framework-backend:latest',
]) {
  test(`rechaza destino fuera del plan: ${ref}`, async () => {
    const w = fixture([]);
    await assert.rejects(() => w.inspectRemoteDigest(ref), /fuera del plan/);
    assert.deepEqual(w.calls, []);
  });
}

for (const status of [302, 401, 403, 429, 500]) {
  test(`bloquea HTTP ${status} del servicio de autenticación`, async () => {
    const w = fixture([() => json({}, status)]);
    await assert.rejects(
      () => w.inspectRemoteDigest(REF),
      new RegExp(`Autenticación GHCR: HTTP ${status}`),
    );
    assert.equal(w.calls.length, 1);
  });

  test(`bloquea HTTP ${status} al consultar el manifiesto`, async () => {
    const w = fixture([auth, () => json({}, status)]);
    await assert.rejects(
      () => w.inspectRemoteDigest(REF),
      new RegExp(`Consulta GHCR: HTTP ${status}`),
    );
    assert.equal(w.calls.length, 2);
  });
}

for (const credentials of [
  {},
  { token: '' },
  { token: 42 },
  { token: 'token\ninvalido' },
  { token: 'uno', access_token: 'otro' },
]) {
  test(`rechaza respuesta de autenticación ${JSON.stringify(credentials)}`, async () => {
    const w = fixture([() => json(credentials)]);
    await assert.rejects(() => w.inspectRemoteDigest(REF));
    assert.equal(w.calls.length, 1);
  });
}

test('rechaza JSON inválido del servicio de autenticación', async () => {
  const w = fixture([() => new Response('no-es-json')]);
  await assert.rejects(() => w.inspectRemoteDigest(REF));
  assert.equal(w.calls.length, 1);
});

for (const code of ['MANIFEST_UNKNOWN', 'NAME_UNKNOWN']) {
  test(`devuelve null ante ausencia confirmada: ${code}`, async () => {
    const w = fixture([auth, () => json({ errors: [{ code }] }, 404)]);
    assert.equal(await w.inspectRemoteDigest(REF), null);
    assert.equal(w.calls.length, 2);
  });
}

for (const body of [
  { errors: [{ code: 'DENIED' }] },
  { errors: [{ code: 'UNAUTHORIZED' }] },
  { errors: [] },
  { errors: [null] },
  { errors: [{ code: 'MANIFEST_UNKNOWN' }, { code: 'DENIED' }] },
]) {
  test(`no interpreta como ausencia el 404 ${JSON.stringify(body)}`, async () => {
    const w = fixture([auth, () => json(body, 404)]);
    await assert.rejects(() => w.inspectRemoteDigest(REF), /no acredita ausencia/);
  });
}

test('rechaza un 404 con cuerpo que no es JSON', async () => {
  const w = fixture([auth, () => new Response('<html>Error</html>', { status: 404 })]);
  await assert.rejects(() => w.inspectRemoteDigest(REF));
});

const invalidImages = [
  ['tipo HTTP incorrecto', () => image(RAW, { 'content-type': 'application/json' })],
  ['digest incorrecto', () => image(RAW, {
    'docker-content-digest': `sha256:${'e'.repeat(64)}`,
  })],
  ['digest ausente', () => new Response(RAW, {
    headers: { 'content-type': OCI_INDEX },
  })],
  ['JSON inválido', () => image('no-es-json')],
  ['esquema incorrecto', () => image(JSON.stringify({
    schemaVersion: 1, mediaType: OCI_INDEX, manifests: [{}],
  }))],
  ['mediaType contradictorio', () => image(JSON.stringify({
    schemaVersion: 2, mediaType: 'application/json', manifests: [{}],
  }))],
  ['índice vacío', () => image(JSON.stringify({
    schemaVersion: 2, mediaType: OCI_INDEX, manifests: [],
  }))],
];

for (const [name, response] of invalidImages) {
  test(`rechaza manifiesto con ${name}`, async () => {
    const w = fixture([auth, response]);
    await assert.rejects(() => w.inspectRemoteDigest(REF));
  });
}

function oversized(limit) {
  return new Response(new ReadableStream({
    start(controller) {
      const chunk = new Uint8Array(Math.floor(limit / 2) + 1);
      controller.enqueue(chunk);
      controller.enqueue(chunk);
      controller.close();
    },
  }));
}

for (const [name, responses] of [
  ['autenticación', [() => oversized(1024 * 1024)]],
  ['manifiesto', [auth, () => oversized(4 * 1024 * 1024)]],
]) {
  test(`limita el tamaño acumulado de la respuesta de ${name}`, async () => {
    const w = fixture(responses);
    await assert.rejects(() => w.inspectRemoteDigest(REF), /supera el límite/);
  });
}

for (const stage of ['autenticación', 'manifiesto']) {
  test(`propaga un fallo de red durante ${stage}`, async () => {
    const failure = new Error('ECONNRESET');
    const w = fixture(stage === 'autenticación' ? [failure] : [auth, failure]);
    await assert.rejects(
      () => w.inspectRemoteDigest(REF),
      error => error === failure,
    );
  });
}

const sensitiveMarkers = [
  'registry-sensitive-first',
  'registry-sensitive-second',
];

for (const [name, credentials] of [
  ['formato inválido', { token: `${sensitiveMarkers[0]} invalid` }],
  ['tokens diferentes', {
    token: sensitiveMarkers[0],
    access_token: sensitiveMarkers[1],
  }],
  ['token alternativo inconsistente', {
    token: null,
    access_token: sensitiveMarkers[1],
  }],
]) {
  test(`el error no conserva credenciales: ${name}`, async () => {
    const w = fixture([() => json(credentials)]);

    await assert.rejects(
      () => w.inspectRemoteDigest(REF),
      error => {
        assert.match(
          error.message,
          /Token de registro inválido|tokens diferentes/,
        );

        const rendered = inspect(error, {
          showHidden: true,
          depth: 5,
          colors: false,
        }) + JSON.stringify(error);

        for (const marker of sensitiveMarkers) {
          assert.equal(
            rendered.includes(marker),
            false,
            'El error conserva un valor sensible.',
          );
        }
        return true;
      },
    );

    assert.equal(w.calls.length, 1);
  });
}