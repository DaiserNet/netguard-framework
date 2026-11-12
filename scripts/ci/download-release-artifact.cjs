'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { Readable, Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');

async function downloadReleaseArtifact({
  repository,
  artifactId,
  expectedDigest,
  token,
  temporaryRoot,
  fetchImpl = fetch,
}) {
  assert.equal(typeof repository, 'string');
  assert.match(repository, /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/);
  assert(!/[\r\n]/.test(repository));
  assert(repository.split('/').every(part => part !== '.' && part !== '..'));

  assert.equal(typeof artifactId, 'string');
  assert.match(artifactId, /^[1-9][0-9]*$/);
  assert(!/[\r\n]/.test(artifactId));

  assert.equal(typeof expectedDigest, 'string');
  assert.equal(expectedDigest.length, 71);
  assert.match(expectedDigest, /^sha256:[a-f0-9]{64}$/);

  assert(
    typeof token === 'string' && token.length > 0 && !/[\r\n]/.test(token),
    'Falta una credencial válida para descargar el artefacto.',
  );

  const root = fs.realpathSync(temporaryRoot);
  assert(fs.statSync(root).isDirectory());
  assert(!/[\r\n]/.test(root), 'Ruta temporal inválida.');

  const project = repository.split('/').map(encodeURIComponent).join('/');
  const redirect = await fetchImpl(
    `https://api.github.com/repos/${project}/actions/artifacts/${artifactId}/zip`,
    {
      method: 'GET',
      redirect: 'manual',
      signal: AbortSignal.timeout(30000),
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'X-GitHub-Api-Version': '2026-03-10',
        'User-Agent': 'netguard-release-downloader',
      },
    },
  );

  assert.equal(
    redirect.status,
    302,
    `GitHub no autorizó la descarga: HTTP ${redirect.status}`,
  );

  const location = redirect.headers.get('location');
  assert(location, 'GitHub no devolvió una ubicación de descarga.');
  const downloadUrl = new URL(location);
  assert(
    downloadUrl.protocol === 'https:' &&
      downloadUrl.username === '' &&
      downloadUrl.password === '',
    'La ubicación de descarga no es válida.',
  );
  if (redirect.body) await redirect.body.cancel();

  const signal = AbortSignal.timeout(10 * 60 * 1000);
  const response = await fetchImpl(downloadUrl.href, {
    method: 'GET',
    redirect: 'error',
    signal,
    headers: {
      Accept: 'application/zip',
      'User-Agent': 'netguard-release-downloader',
    },
  });

  assert.equal(
    response.status,
    200,
    `Descarga del archivo fallida: HTTP ${response.status}`,
  );
  assert(response.body, 'La descarga no tiene contenido.');

  const directory = fs.mkdtempSync(path.join(root, 'netguard-release-'));
  const zip = path.join(directory, 'tested-images.zip');
  const hash = createHash('sha256');
  let bytes = 0;

  const verifier = new Transform({
    transform(chunk, encoding, callback) {
      bytes += chunk.length;
      hash.update(chunk);
      callback(null, chunk);
    },
  });

  await pipeline(
    Readable.fromWeb(response.body),
    verifier,
    fs.createWriteStream(zip, { flags: 'wx', mode: 0o600 }),
    { signal },
  );

  assert(bytes > 0, 'El archivo descargado está vacío.');
  const actualDigest = `sha256:${hash.digest('hex')}`;
  assert.equal(
    actualDigest,
    expectedDigest,
    'El digest del ZIP no coincide con el registrado por GitHub.',
  );

  return { directory, zip, digest: actualDigest, bytes };
}

function required(name) {
  const value = process.env[name];
  assert(value && !/[\r\n]/.test(value), `Variable inválida: ${name}`);
  return value;
}

async function main() {
  const temporaryRoot = fs.realpathSync(required('RUNNER_TEMP'));
  const workspace = fs.realpathSync(required('GITHUB_WORKSPACE'));
  assert(
    temporaryRoot !== workspace &&
      !temporaryRoot.startsWith(workspace + path.sep),
    'RUNNER_TEMP debe quedar fuera del checkout.',
  );

  const result = await downloadReleaseArtifact({
    repository: required('GITHUB_REPOSITORY'),
    artifactId: required('NETGUARD_RELEASE_ARTIFACT_ID'),
    expectedDigest: required('NETGUARD_RELEASE_ARTIFACT_DIGEST'),
    token: required('GH_TOKEN'),
    temporaryRoot,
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
    fs.appendFileSync(
      outputFile,
      `directory=${result.directory}\nzip=${result.zip}\n`,
    );
  }

  console.log(JSON.stringify(result, null, 2));
}

module.exports = { downloadReleaseArtifact };

if (require.main === module) {
  main().catch(error => {
    console.error('Descarga del artefacto fallida: ' + error.message);
    process.exitCode = 1;
  });
}