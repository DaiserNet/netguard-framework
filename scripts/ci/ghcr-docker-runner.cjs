'use strict';

const assert = require('node:assert/strict');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { createPublicationPlan } = require('./ghcr-publication-policy.cjs');

function createDockerRunner(context, {
  dockerConfig,
  username,
  token,
  spawnImpl = spawnSync,
  environment = process.env,
  writeStderr = text => process.stderr.write(text),
}) {
  createPublicationPlan(context);

  assert(
    typeof dockerConfig === 'string' &&
      path.isAbsolute(dockerConfig) &&
      !/[\r\n]/.test(dockerConfig),
    'La configuración de Docker requiere una ruta absoluta válida.',
  );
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
  assert.equal(typeof spawnImpl, 'function');
  assert.equal(typeof writeStderr, 'function');

  const env = { ...environment };

  for (const name of Object.keys(env)) {
    const upper = name.toUpperCase();
    if (
      /TOKEN|PASSWORD|SECRET|AUTHORIZATION|CREDENTIAL/i.test(name) ||
      [
        'DOCKER_CONFIG',
        'DOCKER_AUTH_CONFIG',
        'DOCKER_DEFAULT_PLATFORM',
      ].includes(upper)
    ) {
      delete env[name];
    }
  }

  env.DOCKER_CONFIG = dockerConfig;

  const encodedCredential =
    Buffer.from(`${username}:${token}`, 'utf8').toString('base64');

  function redact(text) {
    return String(text)
      .replaceAll(encodedCredential, '***')
      .replaceAll(token, '***');
  }

  function invoke(args, input = '') {
    let result;

    try {
      result = spawnImpl('docker', ['--config', dockerConfig, ...args], {
        encoding: 'utf8',
        input,
        env,
        shell: false,
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'pipe'],
        timeout: 10 * 60 * 1000,
        maxBuffer: 4 * 1024 * 1024,
      });
    } catch (error) {
      throw new Error(redact(`No se pudo ejecutar Docker: ${error.message}`));
    }

    assert(result && typeof result === 'object', 'Docker no devolvió un resultado.');

    if (result.error || result.status !== 0 || result.signal) {
      const reason = result.error
        ? result.error.code || 'error de ejecución'
        : `código ${result.status}, señal ${result.signal || 'ninguna'}`;
      const detail = redact(
        `${result.stdout || ''}\n${result.stderr || ''}`,
      ).trim();

      throw new Error(
        `Docker ${args.slice(0, 2).join(' ')} falló (${reason}).` +
          (detail ? `\n${detail}` : ''),
      );
    }

    assert.equal(typeof result.stdout, 'string');

    if (result.stderr) {
      writeStderr(redact(result.stderr));
    }

    return redact(result.stdout).trim();
  }

  async function login() {
    return invoke(
      ['login', 'ghcr.io', '--username', username, '--password-stdin'],
      `${token}\n`,
    );
  }

  async function runDocker(args) {
    assert(
      Array.isArray(args) &&
        args.every(arg =>
          typeof arg === 'string' &&
          arg.length > 0 &&
          !/[\r\n]/.test(arg),
        ),
      'Argumentos Docker inválidos.',
    );

    const sizes = { inspect: 5, tag: 4, push: 3 };
    assert(
      args[0] === 'image' &&
        Object.hasOwn(sizes, args[1]) &&
        args.length === sizes[args[1]],
      'Operación Docker no permitida.',
    );

    if (args[1] === 'inspect') {
      assert.equal(args[2], '--format');
    }

    return invoke(args);
  }

  return { login, runDocker };
}

module.exports = { createDockerRunner };