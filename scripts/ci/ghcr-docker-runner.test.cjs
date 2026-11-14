'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const os = require('node:os');
const path = require('node:path');
const { createDockerRunner } = require('./ghcr-docker-runner.cjs');

const USERNAME = 'runner-test';
const TOKEN = 'credential-for-test';
const CONFIG = path.join(os.tmpdir(), 'netguard docker test');
const ENCODED = Buffer.from(`${USERNAME}:${TOKEN}`).toString('base64');
const REF = 'ghcr.io/daisernet/netguard-framework-backend:v0.1.0';
const IMAGE = `sha256:${'b'.repeat(64)}`;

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
      backend: IMAGE,
      frontend: `sha256:${'c'.repeat(64)}`,
    },
  };
}

function result(changes = {}) {
  return { status: 0, signal: null, stdout: 'ok\n', stderr: '', ...changes };
}

function fixture(overrides = {}) {
  const calls = [];
  const responses = [];
  const warnings = [];
  const environment = {
    PATH: '/usr/bin', HOME: '/home/gha', LANG: 'C',
    GH_TOKEN: TOKEN, GITHUB_TOKEN: TOKEN,
    CLIENT_SECRET: 'secret-test', API_PASSWORD: 'password-test',
    AUTHORIZATION: 'auth-test', SERVICE_CREDENTIAL: 'credential-test',
    DOCKER_CONFIG: '/previous', docker_config: '/other',
    DOCKER_AUTH_CONFIG: '{}',
    DOCKER_DEFAULT_PLATFORM: 'linux/amd64',
    docker_default_platform: 'linux/arm64',
  };

  const runner = createDockerRunner(context(), {
    dockerConfig: CONFIG,
    username: USERNAME,
    token: TOKEN,
    environment,
    writeStderr: text => warnings.push(text),
    spawnImpl: (command, args, options) => {
      calls.push({ command, args, options });
      const response = responses.length ? responses.shift() : result();
      if (response instanceof Error) throw response;
      return response;
    },
    ...overrides,
  });

  return { runner, calls, responses, warnings, environment };
}

function assertRedacted(text) {
  assert(!text.includes(TOKEN), 'Se expuso la credencial');
  assert(!text.includes(ENCODED), 'Se expuso la credencial codificada');
}

test('envía la credencial por stdin y usa la configuración explícita', async () => {
  const w = fixture();
  assert.equal(await w.runner.login(), 'ok');
  assert.equal(w.calls.length, 1);

  const call = w.calls[0];
  assert.equal(call.command, 'docker');
  assert.deepEqual(call.args, [
    '--config', CONFIG,
    'login', 'ghcr.io', '--username', USERNAME, '--password-stdin',
  ]);
  assert.equal(call.options.input, `${TOKEN}\n`);
  assertRedacted(JSON.stringify(call.args));
  assertRedacted(JSON.stringify(call.options.env));
});

for (const args of [
  ['image', 'inspect', '--format', '{"id":{{json .Id}}}', IMAGE],
  ['image', 'tag', IMAGE, REF],
  ['image', 'push', REF],
]) {
  test(`ejecuta ${args[1]} con argumentos separados y límites explícitos`, async () => {
    const w = fixture();
    assert.equal(await w.runner.runDocker(args), 'ok');
    assert.equal(w.calls.length, 1);

    const call = w.calls[0];
    assert.equal(call.command, 'docker');
    assert.deepEqual(call.args, ['--config', CONFIG, ...args]);
    assert.equal(call.options.input, '');
    assert.equal(call.options.shell, false);
    assert.equal(call.options.windowsHide, true);
    assert.equal(call.options.encoding, 'utf8');
    assert.deepEqual(call.options.stdio, ['pipe', 'pipe', 'pipe']);
    assert.equal(call.options.timeout, 600000);
    assert.equal(call.options.maxBuffer, 4194304);
  });
}

test('retira secretos y plataforma por defecto sin modificar el entorno original', async () => {
  const w = fixture();
  const original = { ...w.environment };

  await w.runner.runDocker(['image', 'push', REF]);

  assert.deepEqual(w.calls[0].options.env, {
    PATH: '/usr/bin',
    HOME: '/home/gha',
    LANG: 'C',
    DOCKER_CONFIG: CONFIG,
  });
  assert.deepEqual(w.environment, original);
});

test('conserva advertencias y salida ocultando ambas formas de la credencial', async () => {
  const w = fixture();
  w.responses.push(result({
    stdout: `salida ${TOKEN} ${ENCODED}\n`,
    stderr: `advertencia ${TOKEN} ${ENCODED}\n`,
  }));

  const output = await w.runner.runDocker(['image', 'push', REF]);

  assert.equal(output, 'salida *** ***');
  assert.deepEqual(w.warnings, ['advertencia *** ***\n']);
  assertRedacted(output + w.warnings.join(''));
});

test('propaga códigos distintos de cero con diagnósticos saneados', async () => {
  const w = fixture();
  w.responses.push(result({
    status: 1,
    stdout: `salida parcial ${TOKEN}`,
    stderr: `acceso denegado ${ENCODED}`,
  }));

  await assert.rejects(
    () => w.runner.runDocker(['image', 'push', REF]),
    error => {
      assert.match(error.message, /código 1/);
      assert.match(error.message, /salida parcial/);
      assert.match(error.message, /acceso denegado/);
      assertRedacted(error.stack);
      return true;
    },
  );
});

test('trata una terminación por señal como fallo', async () => {
  const w = fixture();
  w.responses.push(result({ status: null, signal: 'SIGTERM' }));

  await assert.rejects(
    () => w.runner.runDocker(['image', 'push', REF]),
    /señal SIGTERM/,
  );
});

for (const code of ['ENOENT', 'ETIMEDOUT', 'ENOBUFS']) {
  test(`propaga el error de ejecución ${code}`, async () => {
    const w = fixture();
    w.responses.push(result({ status: null, error: { code } }));

    await assert.rejects(
      () => w.runner.runDocker(['image', 'push', REF]),
      new RegExp(code),
    );
    assert.equal(w.calls.length, 1);
  });
}

test('oculta credenciales en excepciones lanzadas por el ejecutor', async () => {
  const w = fixture();
  w.responses.push(new Error(`fallo ${TOKEN} ${ENCODED}`));

  await assert.rejects(
    () => w.runner.login(),
    error => {
      assert.match(error.message, /No se pudo ejecutar Docker/);
      assert.match(error.message, /fallo/);
      assertRedacted(error.stack);
      return true;
    },
  );
});

for (const args of [
  ['build', '.'],
  ['container', 'run', 'image'],
  ['image', 'rm', IMAGE],
  ['image', 'push', '--platform', 'linux/amd64', REF],
  ['image', 'push', '--all-tags', 'ghcr.io/daisernet/netguard-framework-backend'],
  ['image', 'push', `${REF}\n`],
  ['image', 'inspect', '--otro', '{{.Id}}', IMAGE],
  'image push referencia',
]) {
  test(`bloquea argumentos no permitidos: ${JSON.stringify(args)}`, async () => {
    const w = fixture();
    await assert.rejects(() => w.runner.runDocker(args));
    assert.deepEqual(w.calls, []);
  });
}

for (const [name, changes, expected] of [
  ['ruta relativa', { dockerConfig: 'relative-config' }, /ruta absoluta/],
  ['usuario con separador', { username: 'bad:user' }, /Usuario/],
  ['credencial vacía', { token: '' }, /Credencial/],
  ['credencial con salto', { token: 'bad\nvalue' }, /Credencial/],
]) {
  test(`rechaza ${name}`, () => {
    assert.throws(() => fixture(changes), expected);
  });
}

test('rechaza contexto manual antes de ejecutar procesos', () => {
  let calls = 0;

  assert.throws(() => createDockerRunner(
    { ...context(), eventName: 'workflow_dispatch' },
    {
      dockerConfig: CONFIG,
      username: USERNAME,
      token: TOKEN,
      environment: {},
      writeStderr: () => {},
      spawnImpl: () => { calls += 1; return result(); },
    },
  ));

  assert.equal(calls, 0);
});