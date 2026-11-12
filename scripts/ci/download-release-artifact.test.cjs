'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { downloadReleaseArtifact } = require('./download-release-artifact.cjs');

const content = Buffer.from('Contenido simulado para comprobar la descarga.');
const digest = `sha256:${createHash('sha256').update(content).digest('hex')}`;
const signedUrl = 'https://files.example.test/artifact.zip?signature=ficticia';

function scenario(t, options = {}) {
  const parent = fs.realpathSync(os.tmpdir());
  const root = fs.mkdtempSync(path.join(parent, 'netguard-artifact-test-'));

  t.after(() => {
    const stat = fs.lstatSync(root);
    assert(stat.isDirectory() && !stat.isSymbolicLink());
    assert.equal(fs.realpathSync(root), root);
    assert.equal(path.dirname(root), parent);
    assert.match(path.basename(root), /^netguard-artifact-test-[A-Za-z0-9]{6}$/);
    fs.rmSync(root, { recursive: true });
  });

  const calls = [];
  const args = {
    repository: 'DaiserNet/netguard-framework',
    artifactId: '500',
    expectedDigest: options.expectedDigest ?? digest,
    token: 'test-token',
    temporaryRoot: root,
    fetchImpl: async (address, request) => {
      calls.push({ address: String(address), request });

      if (calls.length === 1) {
        const location = options.location === undefined
          ? signedUrl
          : options.location;
        return new Response(null, {
          status: options.apiStatus ?? 302,
          headers: location === null ? {} : { Location: location },
        });
      }

      assert.equal(calls.length, 2, 'Se produjo una consulta adicional.');
      const body = options.body === undefined ? content : options.body;
      return new Response(body, { status: options.blobStatus ?? 200 });
    },
  };

  return { args, calls, root };
}

test('descarga bytes íntegros y envía el token solo a GitHub', async t => {
  const { args, calls, root } = scenario(t);
  const result = await downloadReleaseArtifact(args);

  assert.equal(result.digest, digest);
  assert.equal(result.bytes, content.length);
  assert.deepEqual(fs.readFileSync(result.zip), content);
  assert.equal(path.dirname(result.directory), root);
  assert.equal(path.dirname(result.zip), result.directory);
  assert.equal(calls.length, 2);

  assert.equal(
    calls[0].address,
    'https://api.github.com/repos/DaiserNet/netguard-framework/actions/artifacts/500/zip',
  );
  assert.equal(calls[0].request.method, 'GET');
  assert.equal(calls[0].request.redirect, 'manual');
  assert.equal(
    new Headers(calls[0].request.headers).get('authorization'),
    'Bearer test-token',
  );

  assert.equal(calls[1].address, signedUrl);
  assert.equal(calls[1].request.method, 'GET');
  assert.equal(calls[1].request.redirect, 'error');
  assert.equal(
    new Headers(calls[1].request.headers).has('authorization'),
    false,
  );
});

test('bloquea un digest diferente del registrado', async t => {
  const { args } = scenario(t, {
    expectedDigest: `sha256:${'0'.repeat(64)}`,
  });
  await assert.rejects(
    downloadReleaseArtifact(args),
    /El digest del ZIP no coincide/,
  );
});

for (const status of [403, 404, 410]) {
  test(`bloquea la respuesta HTTP ${status} de GitHub`, async t => {
    const { args, calls } = scenario(t, { apiStatus: status });
    await assert.rejects(
      downloadReleaseArtifact(args),
      new RegExp(`HTTP ${status}`),
    );
    assert.equal(calls.length, 1);
  });
}

for (const status of [403, 500]) {
  test(`bloquea la respuesta HTTP ${status} del servidor del archivo`, async t => {
    const { args } = scenario(t, { blobStatus: status });
    await assert.rejects(
      downloadReleaseArtifact(args),
      new RegExp(`HTTP ${status}`),
    );
  });
}

test('bloquea una redirección sin ubicación', async t => {
  const { args, calls } = scenario(t, { location: null });
  await assert.rejects(
    downloadReleaseArtifact(args),
    /no devolvió una ubicación/,
  );
  assert.equal(calls.length, 1);
});

for (const location of [
  'http://files.example.test/artifact.zip',
  'https://user:password@files.example.test/artifact.zip',
]) {
  test(`rechaza una ubicación insegura: ${new URL(location).protocol}`, async t => {
    const { args, calls } = scenario(t, { location });
    await assert.rejects(
      downloadReleaseArtifact(args),
      /ubicación de descarga no es válida/,
    );
    assert.equal(calls.length, 1);
  });
}

test('bloquea una respuesta sin cuerpo', async t => {
  const { args } = scenario(t, { body: null });
  await assert.rejects(
    downloadReleaseArtifact(args),
    /no tiene contenido/,
  );
});

test('bloquea un archivo de cero bytes', async t => {
  const { args } = scenario(t, { body: Buffer.alloc(0) });
  await assert.rejects(
    downloadReleaseArtifact(args),
    /archivo descargado está vacío/,
  );
});

test('propaga una interrupción durante la descarga', async t => {
  let sent = false;
  const body = new ReadableStream({
    pull(controller) {
      if (!sent) {
        sent = true;
        controller.enqueue(new Uint8Array([1, 2, 3]));
      } else {
        controller.error(new Error('Corte simulado de descarga'));
      }
    },
  });

  const { args } = scenario(t, { body });
  await assert.rejects(
    downloadReleaseArtifact(args),
    /Corte simulado de descarga/,
  );
});

test('propaga un error de red', async t => {
  const { args } = scenario(t);
  args.fetchImpl = async () => {
    throw new Error('Fallo de red simulado');
  };
  await assert.rejects(
    downloadReleaseArtifact(args),
    /Fallo de red simulado/,
  );
});

for (const artifactId of ['500\n', '../500', '0']) {
  test(`rechaza un ID inválido antes de enviar credenciales: ${JSON.stringify(artifactId)}`, async t => {
    const { args, calls } = scenario(t);
    args.artifactId = artifactId;

    await assert.rejects(
      downloadReleaseArtifact(args),
      { code: 'ERR_ASSERTION' },
    );
    assert.equal(calls.length, 0);
  });
}