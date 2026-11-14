'use strict';

const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { createPublicationPlan } = require('./ghcr-publication-policy.cjs');

const OCI_INDEX = 'application/vnd.oci.image.index.v1+json';

async function readLimited(response, limit) {
  const chunks = [];
  let size = 0;

  for await (const chunk of response.body || []) {
    const buffer = Buffer.from(chunk);
    size += buffer.length;
    assert(size <= limit, 'La respuesta de GHCR supera el límite permitido.');
    chunks.push(buffer);
  }

  return Buffer.concat(chunks);
}

function createGhcrRegistry(context, {
  username,
  token,
  fetchImpl = fetch,
}) {
  const plan = createPublicationPlan(context);

  assert(
    typeof username === 'string' &&
      username.length > 0 &&
      !/[:\r\n]/.test(username),
    'Usuario de GHCR inválido.',
  );
  assert(
    typeof token === 'string' &&
      token.length > 0 &&
      !/[\r\n]/.test(token),
    'Credencial de GHCR inválida.',
  );
  assert.equal(typeof fetchImpl, 'function');

  const allowed = new Map();

  for (const image of Object.values(plan.images)) {
    for (const ref of [image.versionRef, image.shaRef]) {
      const [name, tag] = ref.slice('ghcr.io/'.length).split(':');
      allowed.set(ref, { name, tag });
    }
  }

  async function get(url, headers) {
    return fetchImpl(url, {
      method: 'GET',
      redirect: 'error',
      signal: AbortSignal.timeout(30000),
      headers,
    });
  }

  async function inspectRemoteDigest(ref) {
    assert(allowed.has(ref), 'Referencia fuera del plan aprobado.');
    const { name, tag } = allowed.get(ref);

    const tokenUrl = new URL('https://ghcr.io/token');
    tokenUrl.searchParams.set('service', 'ghcr.io');
    tokenUrl.searchParams.set('scope', `repository:${name}:pull,push`);

    const basic = Buffer.from(`${username}:${token}`, 'utf8').toString('base64');
    const auth = await get(tokenUrl.toString(), {
      Accept: 'application/json',
      Authorization: `Basic ${basic}`,
    });
    const authBody = await readLimited(auth, 1024 * 1024);

    assert.equal(auth.status, 200, `Autenticación GHCR: HTTP ${auth.status}`);

    const credentials = JSON.parse(authBody.toString('utf8'));
    const bearer = credentials.token ?? credentials.access_token;

    assert.equal(typeof bearer, 'string', 'Falta el token de registro.');
    assert(
      /^[\x21-\x7e]+$/.test(bearer),
      'Token de registro inválido.',
    );

    if (
      credentials.token !== undefined &&
      credentials.access_token !== undefined
    ) {
      assert(
        credentials.token === credentials.access_token,
        'La respuesta contiene tokens diferentes.',
      );
    }

    const response = await get(
      `https://ghcr.io/v2/${name}/manifests/${encodeURIComponent(tag)}`,
      {
        Accept: OCI_INDEX,
        Authorization: `Bearer ${bearer}`,
      },
    );
    const body = await readLimited(response, 4 * 1024 * 1024);

    if (response.status === 404) {
      const error = JSON.parse(body.toString('utf8'));
      const missingCodes = new Set(['MANIFEST_UNKNOWN', 'NAME_UNKNOWN']);

      assert(
        Array.isArray(error.errors) &&
          error.errors.length > 0 &&
          error.errors.every(entry =>
            entry !== null &&
            typeof entry === 'object' &&
            missingCodes.has(entry.code),
          ),
        'GHCR devolvió un 404 que no acredita ausencia del destino.',
      );

      return null;
    }

    assert.equal(response.status, 200, `Consulta GHCR: HTTP ${response.status}`);

    const mediaType = response.headers.get('content-type')
      ?.split(';')[0].trim();
    assert.equal(mediaType, OCI_INDEX, 'El destino no contiene un índice OCI.');

    const advertisedDigest = response.headers.get('docker-content-digest');
    assert.match(advertisedDigest, /^sha256:[a-f0-9]{64}$/);

    const computedDigest = `sha256:${createHash('sha256').update(body).digest('hex')}`;
    assert.equal(
      advertisedDigest,
      computedDigest,
      'El digest anunciado no coincide con el manifiesto recibido.',
    );

    const manifest = JSON.parse(body.toString('utf8'));
    assert.equal(manifest.schemaVersion, 2);
    assert.equal(manifest.mediaType, OCI_INDEX);
    assert(Array.isArray(manifest.manifests) && manifest.manifests.length > 0);

    return computedDigest;
  }

  return { inspectRemoteDigest };
}

module.exports = { createGhcrRegistry };