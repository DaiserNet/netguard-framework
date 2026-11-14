'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { createPublicationPlan } = require('./ghcr-publication-policy.cjs');
const { runRelease } = require('./publish-ghcr-release.cjs');
const {
  createCredentialDirectory,
  removeCredentialDirectory,
} = require('./ghcr-credential-directory.cjs');

assert.equal(process.platform, 'linux', 'Ejecutar estas pruebas en Linux.');

const TOKEN = 'credential-for-test';
const ACTOR = 'runner-test';
const ENCODED = Buffer.from(`${ACTOR}:${TOKEN}`).toString('base64');

function assertPrivate(text) {
  assert(!text.includes(TOKEN));
  assert(!text.includes(ENCODED));
}

function fixture(t) {
  const temporaryRoot = fs.realpathSync(os.tmpdir());
  const base = fs.mkdtempSync(path.join(temporaryRoot, 'netguard-entry-test-'));

  t.after(() => {
    assert.equal(path.dirname(base), temporaryRoot);
    assert.match(path.basename(base), /^netguard-entry-test-[A-Za-z0-9]{6}$/);
    const info = fs.lstatSync(base);
    assert(info.isDirectory() && !info.isSymbolicLink());
    assert.equal(info.uid, process.getuid());
    assert.equal(fs.realpathSync(base), base);
    fs.rmSync(base, { recursive: true, force: false });
  });

  const root = path.join(base, 'runner-temp');
  const workspace = path.join(base, 'checkout');
  const output = path.join(base, 'github-output');
  fs.mkdirSync(root, { mode: 0o700 });
  fs.mkdirSync(workspace, { mode: 0o700 });
  fs.writeFileSync(output, '', { flag: 'wx', mode: 0o600 });

  const environment = {
    GITHUB_ACTIONS: 'true',
    GITHUB_REPOSITORY: 'DaiserNet/netguard-framework',
    GITHUB_EVENT_NAME: 'push',
    GITHUB_REF_TYPE: 'tag',
    GITHUB_REF: 'refs/tags/v0.1.0',
    GITHUB_ACTOR: ACTOR,
    GITHUB_RUN_ID: '300',
    GITHUB_RUN_ATTEMPT: '1',
    GITHUB_OUTPUT: output,
    GITHUB_WORKSPACE: workspace,
    RUNNER_TEMP: root,
    GH_TOKEN: TOKEN,
    NETGUARD_RELEASE_VALIDATION_RESULT: 'success',
    NETGUARD_RELEASE_MODE: 'tag',
    NETGUARD_RELEASE_TAG: 'v0.1.0',
    NETGUARD_RELEASE_SHA: 'a'.repeat(40),
    NETGUARD_RELEASE_BACKEND_IMAGE_ID: `sha256:${'b'.repeat(64)}`,
    NETGUARD_RELEASE_FRONTEND_IMAGE_ID: `sha256:${'c'.repeat(64)}`,
    NETGUARD_EXPECTED_BACKEND: `sha256:${'b'.repeat(64)}`,
    NETGUARD_EXPECTED_FRONTEND: `sha256:${'c'.repeat(64)}`,
    NETGUARD_RELEASE_CI_RUN_ID: '100',
    NETGUARD_RELEASE_CI_RUN_ATTEMPT: '2',
    NETGUARD_RELEASE_ARTIFACT_ID: '200',
    NETGUARD_RELEASE_ARTIFACT_NAME: 'tested-images-100-2',
    NETGUARD_RELEASE_ARTIFACT_DIGEST: `sha256:${'d'.repeat(64)}`,
  };

  const calls = [];
  const logs = [];
  const state = { failure: null, directoryOverride: null };
  const report = path.join(root, 'netguard-ghcr-publication-300-1.json');
  const progress = path.join(root, 'netguard-ghcr-publication-300-1.jsonl');

  async function publish(context, options) {
    calls.push({ context, options });
    assert.equal(options.username, ACTOR);
    assert.equal(options.token, TOKEN);

    const directory = createCredentialDirectory(options.root, options.workspace);
    try {
      await options.onDirectory(state.directoryOverride || directory);
      options.log(`progreso ${TOKEN} ${ENCODED}`);
      if (state.failure) throw state.failure;

      const plan = createPublicationPlan(context);
      return {
        ...plan,
        publications: Object.entries(plan.images).flatMap(([component, image]) =>
          [image.versionRef, image.shaRef].map(ref => ({
            component, ref, digest: image.imageId, action: 'pushed',
          })),
        ),
      };
    } finally {
      removeCredentialDirectory(options.root, options.workspace, directory);
    }
  }

  function outputs() {
    return Object.fromEntries(
      fs.readFileSync(output, 'utf8').split('\n').filter(Boolean).map(line => {
        const index = line.indexOf('=');
        assert(index > 0);
        return [line.slice(0, index), line.slice(index + 1)];
      }),
    );
  }

  return {
    base, root, workspace, output, environment, calls, logs, state,
    report, progress, outputs,
    run: changes => runRelease(environment, {
      readCheckoutSha: async value => {
        assert.equal(value, workspace);
        return environment.NETGUARD_RELEASE_SHA;
      },
      publish,
      writeLog: message => logs.push(message),
      ...changes,
    }),
  };
}

test('registra éxito, procedencia, resultados y archivos privados', async t => {
  const w = fixture(t);
  const result = await w.run();
  const record = JSON.parse(fs.readFileSync(w.report, 'utf8'));

  assert.equal(record.status, 'success');
  assert.equal(record.sha, w.environment.NETGUARD_RELEASE_SHA);
  assert.equal(record.ciRunId, '100');
  assert.equal(record.ciRunAttempt, '2');
  assert.equal(record.releaseRunId, '300');
  assert.equal(record.releaseRunAttempt, '1');
  assert.equal(record.artifactName, 'tested-images-100-2');
  assert.equal(record.artifactDigest, w.environment.NETGUARD_RELEASE_ARTIFACT_DIGEST);
  assert.deepEqual(record.publication, result.publication);
  assert.equal(record.publication.publications.length, 4);
  assert.equal(w.calls.length, 1);

  const outputs = w.outputs();
  assert.equal(outputs.report, w.report);
  assert.equal(outputs.progress, w.progress);
  assert.equal(path.dirname(outputs.docker_config), w.root);
  assert.equal(fs.existsSync(outputs.docker_config), false);

  for (const file of [w.report, w.progress]) {
    assert.equal(fs.statSync(file).uid, process.getuid());
    assert.equal(fs.statSync(file).mode & 0o7777, 0o600);
    assertPrivate(fs.readFileSync(file, 'utf8'));
  }
  assertPrivate(w.logs.join('\n'));
});

test('bloquea un checkout diferente antes de publicar o crear informes', async t => {
  const w = fixture(t);

  await assert.rejects(
    () => w.run({ readCheckoutSha: async () => 'e'.repeat(40) }),
    /checkout no corresponde/,
  );
  assert.equal(w.calls.length, 0);
  assert.deepEqual(fs.readdirSync(w.root), []);
  assert.equal(fs.readFileSync(w.output, 'utf8'), '');
});

test('bloquea ejecución manual antes de escribir archivos', async t => {
  const w = fixture(t);
  w.environment.GITHUB_EVENT_NAME = 'workflow_dispatch';

  await assert.rejects(() => w.run());
  assert.equal(w.calls.length, 0);
  assert.deepEqual(fs.readdirSync(w.root), []);
});

test('rechaza RUNNER_TEMP dentro del checkout', async t => {
  const w = fixture(t);
  const nested = path.join(w.workspace, 'temporary');
  fs.mkdirSync(nested, { mode: 0o700 });
  w.environment.RUNNER_TEMP = nested;

  await assert.rejects(() => w.run(), /fuera del checkout/);
  assert.equal(w.calls.length, 0);
  assert.deepEqual(fs.readdirSync(nested), []);
});

test('rechaza GITHUB_OUTPUT simbólico sin modificar su destino', async t => {
  const w = fixture(t);
  const link = path.join(w.base, 'output-link');
  fs.symlinkSync(w.output, link);
  w.environment.GITHUB_OUTPUT = link;

  await assert.rejects(() => w.run());
  assert.equal(w.calls.length, 0);
  assert.equal(fs.readFileSync(w.output, 'utf8'), '');
  assert.deepEqual(fs.readdirSync(w.root), []);
});

test('registra fallos, causas y errores agregados ocultando credenciales', async t => {
  const w = fixture(t);
  const failure = new AggregateError([
    new Error(`primero ${TOKEN}`),
    new Error(`segundo ${ENCODED}`),
  ], `publicación fallida ${TOKEN}`);
  failure.cause = Object.assign(new Error(`red ${ENCODED}`), {
    code: 'ECONNRESET',
  });
  w.state.failure = failure;

  await assert.rejects(() => w.run(), error => error === failure);

  const text = fs.readFileSync(w.report, 'utf8');
  const record = JSON.parse(text);
  assert.equal(record.status, 'failure');
  assert.equal(record.error.errors.length, 2);
  assert.equal(record.error.cause.code, 'ECONNRESET');
  assert.equal(record.ciRunId, '100');
  assertPrivate(text);
  assertPrivate(fs.readFileSync(w.progress, 'utf8'));
  assertPrivate(w.logs.join('\n'));
  assert.equal(fs.existsSync(w.outputs().docker_config), false);
});

test('rechaza registrar una carpeta de credenciales ajena a RUNNER_TEMP', async t => {
  const w = fixture(t);
  w.state.directoryOverride = w.workspace;

  await assert.rejects(() => w.run());
  assert.equal(JSON.parse(fs.readFileSync(w.report, 'utf8')).status, 'failure');
  assert.equal(Object.hasOwn(w.outputs(), 'docker_config'), false);
  assert.deepEqual(
    fs.readdirSync(w.root, { withFileTypes: true }).filter(item => item.isDirectory()),
    [],
  );
});

test('propaga un fallo del logger y conserva el informe de fallo', async t => {
  const w = fixture(t);
  const failure = new Error('logger fallido');

  await assert.rejects(
    () => w.run({ writeLog: () => { throw failure; } }),
    error => error === failure,
  );
  assert.equal(JSON.parse(fs.readFileSync(w.report, 'utf8')).status, 'failure');
  assertPrivate(fs.readFileSync(w.progress, 'utf8'));
  assert.equal(fs.existsSync(w.outputs().docker_config), false);
});

test('evita sobrescribir evidencia existente de la misma ejecución', async t => {
  const w = fixture(t);
  await w.run();
  const previous = fs.readFileSync(w.report, 'utf8');

  await assert.rejects(() => w.run(), error => error.code === 'EEXIST');
  assert.equal(w.calls.length, 1);
  assert.equal(fs.readFileSync(w.report, 'utf8'), previous);
});

test('conserva el error principal y el error al guardar evidencia', async t => {
  const w = fixture(t);
  const primary = new Error('publicación fallida');
  const evidence = new Error('evidencia fallida');
  const original = fs.writeFileSync;
  let block = false;

  t.mock.method(fs, 'writeFileSync', (file, ...args) => {
    if (block && file === w.report) throw evidence;
    return original(file, ...args);
  });

  try {
    await assert.rejects(
      () => w.run({
        publish: async () => {
          block = true;
          throw primary;
        },
      }),
      error => {
        assert(error instanceof AggregateError);
        assert.equal(error.errors[0], primary);
        assert.equal(error.errors[1], evidence);
        return true;
      },
    );
  } finally {
    t.mock.restoreAll();
  }
});

test('la entrada CLI devuelve código 1 y oculta credenciales al fallar', t => {
  const w = fixture(t);
  const result = spawnSync(
    process.execPath,
    [path.join(__dirname, 'publish-ghcr-release.cjs')],
    {
      cwd: w.workspace,
      env: {
        ...w.environment,
        PATH: process.env.PATH,
        GITHUB_ACTIONS: TOKEN,
      },
      encoding: 'utf8',
      shell: false,
      timeout: 5000,
      maxBuffer: 1024 * 1024,
    },
  );

  assert.ifError(result.error);
  assert.equal(result.status, 1);
  assert.match(JSON.parse(result.stderr).message, /requiere GitHub Actions/);
  assertPrivate(result.stdout + result.stderr);
  assert.deepEqual(fs.readdirSync(w.root), []);
});