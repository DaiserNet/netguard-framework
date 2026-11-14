'use strict';

const assert = require('node:assert/strict');
const { createPublicationPlan } = require('./ghcr-publication-policy.cjs');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { validateReleaseLocations } = require('./ghcr-credential-directory.cjs');
const { publishWithSession } = require('./ghcr-publish-session.cjs');

function required(environment, name) {
  const value = environment[name];
  assert(
    typeof value === 'string' &&
      value.length > 0 &&
      !/[\r\n]/.test(value),
    `Variable inválida: ${name}`,
  );
  return value;
}

function readReleaseContext(environment) {
  assert.equal(
    environment.GITHUB_ACTIONS,
    'true',
    'La publicación requiere GitHub Actions.',
  );

  const context = {
    repository: required(environment, 'GITHUB_REPOSITORY'),
    validationResult: required(environment, 'NETGUARD_RELEASE_VALIDATION_RESULT'),
    eventName: required(environment, 'GITHUB_EVENT_NAME'),
    refType: required(environment, 'GITHUB_REF_TYPE'),
    mode: required(environment, 'NETGUARD_RELEASE_MODE'),
    ref: required(environment, 'GITHUB_REF'),
    version: required(environment, 'NETGUARD_RELEASE_TAG'),
    sha: required(environment, 'NETGUARD_RELEASE_SHA'),
    imageIds: {
      backend: required(environment, 'NETGUARD_RELEASE_BACKEND_IMAGE_ID'),
      frontend: required(environment, 'NETGUARD_RELEASE_FRONTEND_IMAGE_ID'),
    },
  };

  createPublicationPlan(context);

  for (const component of ['backend', 'frontend']) {
    const expected = required(
      environment,
      `NETGUARD_EXPECTED_${component.toUpperCase()}`,
    );
    assert.equal(
      context.imageIds[component],
      expected,
      `La imagen cargada no coincide con la aprobada: ${component}`,
    );
  }

  const provenance = {
    ciRunId: required(environment, 'NETGUARD_RELEASE_CI_RUN_ID'),
    ciRunAttempt: required(environment, 'NETGUARD_RELEASE_CI_RUN_ATTEMPT'),
    artifactId: required(environment, 'NETGUARD_RELEASE_ARTIFACT_ID'),
    artifactName: required(environment, 'NETGUARD_RELEASE_ARTIFACT_NAME'),
    artifactDigest: required(environment, 'NETGUARD_RELEASE_ARTIFACT_DIGEST'),
  };

  for (const name of ['ciRunId', 'ciRunAttempt', 'artifactId']) {
    assert.match(provenance[name], /^[1-9][0-9]*$/, `Identificador inválido: ${name}`);
  }

  assert.equal(
    provenance.artifactName,
    `tested-images-${provenance.ciRunId}-${provenance.ciRunAttempt}`,
    'El nombre del artefacto no corresponde a la CI seleccionada.',
  );
  assert.match(provenance.artifactDigest, /^sha256:[a-f0-9]{64}$/);

  return { context, provenance };
}

function redactor(username = '', token = '') {
  const encoded = Buffer.from(`${username}:${token}`, 'utf8').toString('base64');

  return value => {
    let text = String(value);
    if (token) {
      text = text.replaceAll(encoded, '***').replaceAll(token, '***');
    }
    return text;
  };
}

function describeError(error, mask, depth = 0) {
  const detail = {
    name: mask(error?.name || 'Error'),
    message: mask(error?.message ?? String(error)),
  };

  for (const key of ['stack', 'code', 'stdout', 'stderr']) {
    if (error?.[key] !== undefined && error[key] !== null) {
      detail[key] = mask(error[key]);
    }
  }

  if (depth < 4) {
    if (error instanceof AggregateError) {
      detail.errors = Array.from(
        error.errors,
        item => describeError(item, mask, depth + 1),
      );
    }
    if (error?.cause !== undefined) {
      detail.cause = describeError(error.cause, mask, depth + 1);
    }
  }

  return detail;
}

function defaultCheckoutSha(workspace) {
  const environment = { ...process.env };
  for (const name of Object.keys(environment)) {
    if (/TOKEN|PASSWORD|SECRET|AUTHORIZATION|CREDENTIAL/i.test(name)) {
      delete environment[name];
    }
  }

  return execFileSync('git', ['rev-parse', 'HEAD'], {
    cwd: workspace,
    env: environment,
    encoding: 'utf8',
    shell: false,
    timeout: 10000,
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

async function runRelease(environment = process.env, {
  readCheckoutSha = defaultCheckoutSha,
  publish = publishWithSession,
  writeLog = message => console.log(message),
} = {}) {
  const { context, provenance } = readReleaseContext(environment);
  assert.equal(typeof readCheckoutSha, 'function');
  assert.equal(typeof publish, 'function');
  assert.equal(typeof writeLog, 'function');

  const username = required(environment, 'GITHUB_ACTOR');
  const token = required(environment, 'GH_TOKEN');
  const mask = redactor(username, token);
  const root = validateReleaseLocations(
    required(environment, 'RUNNER_TEMP'),
    required(environment, 'GITHUB_WORKSPACE'),
  );
  const workspace = path.resolve(environment.GITHUB_WORKSPACE);

  const outputValue = required(environment, 'GITHUB_OUTPUT');
  assert(path.isAbsolute(outputValue), 'GITHUB_OUTPUT requiere una ruta absoluta.');
  const outputFile = path.resolve(outputValue);
  const outputInfo = fs.lstatSync(outputFile);
  assert(outputInfo.isFile() && !outputInfo.isSymbolicLink());
  assert.equal(outputInfo.uid, process.getuid());
  assert.equal(fs.realpathSync(outputFile), outputFile);

  const releaseRunId = required(environment, 'GITHUB_RUN_ID');
  const releaseRunAttempt = required(environment, 'GITHUB_RUN_ATTEMPT');
  assert.match(releaseRunId, /^[1-9][0-9]*$/);
  assert.match(releaseRunAttempt, /^[1-9][0-9]*$/);

  assert.equal(
    await readCheckoutSha(workspace),
    context.sha,
    'El checkout no corresponde al commit aprobado.',
  );

  const prefix = `netguard-ghcr-publication-${releaseRunId}-${releaseRunAttempt}`;
  const report = path.join(root, `${prefix}.json`);
  const progress = path.join(root, `${prefix}.jsonl`);
  const metadata = {
    schemaVersion: 1,
    repository: context.repository,
    version: context.version,
    sha: context.sha,
    ...provenance,
    releaseRunId,
    releaseRunAttempt,
    expectedImages: context.imageIds,
  };

  function save(data, flag = 'w') {
    fs.writeFileSync(
      report,
      JSON.stringify({ ...metadata, ...data }, null, 2) + '\n',
      { flag, mode: 0o600 },
    );
    fs.chmodSync(report, 0o600);
  }

  function output(name, value) {
    assert(typeof value === 'string' && !/[\r\n]/.test(value));
    fs.appendFileSync(outputFile, `${name}=${value}\n`, 'utf8');
  }

  save({ status: 'running' }, 'wx');
  fs.writeFileSync(progress, '', { flag: 'wx', mode: 0o600 });
  fs.chmodSync(progress, 0o600);
  output('report', report);
  output('progress', progress);

  let publication;

  try {
    publication = await publish(context, {
      root,
      workspace,
      username,
      token,
      onDirectory: directory => {
        assert(path.isAbsolute(directory));
        assert.equal(path.dirname(directory), root);
        assert.match(path.basename(directory), /^netguard-ghcr-[A-Za-z0-9]{6}$/);
        output('docker_config', directory);
      },
      log: message => {
        const safe = mask(message);
        fs.appendFileSync(
          progress,
          JSON.stringify({ time: new Date().toISOString(), message: safe }) + '\n',
          'utf8',
        );
        writeLog(safe);
      },
    });

    save({ status: 'success', publication });
    return { report, progress, publication };
  } catch (error) {
    try {
      save({
        status: 'failure',
        publication,
        error: describeError(error, mask),
      });
    } catch (reportError) {
      throw new AggregateError(
        [error, reportError],
        'Fallaron la operación y el registro de evidencia.',
      );
    }
    throw error;
  }
}

if (require.main === module) {
  runRelease()
    .then(({ report, progress }) => {
      console.log(JSON.stringify({ report, progress }, null, 2));
    })
    .catch(error => {
      const mask = redactor(process.env.GITHUB_ACTOR, process.env.GH_TOKEN);
      console.error(JSON.stringify(describeError(error, mask), null, 2));
      process.exitCode = 1;
    });
}

module.exports = { readReleaseContext, runRelease };