'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

function required(name) {
  const value = process.env[name];
  assert(value && !/[\r\n]/.test(value), `Variable inválida: ${name}`);
  return value;
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
    timeout: 10 * 60 * 1000,
    maxBuffer: 1024 * 1024,
    ...options,
  });
  if (result.error) throw result.error;
  assert.equal(result.status, 0, `Falló ${command}: código ${result.status}`);
  return result.stdout.trim();
}

function rows(file, header, count) {
  const lines = fs.readFileSync(file, 'utf8').trim().split(/\r?\n/);
  assert.equal(lines.shift(), header, `Cabecera inválida: ${file}`);
  assert.equal(lines.length, count, `Número de filas inválido: ${file}`);
  return lines;
}

try {
  assert.equal(process.platform, 'linux', 'La exportación requiere Linux.');
  assert.equal(process.env.GITHUB_ACTIONS, 'true', 'Se requiere GitHub Actions.');

  const workspace = fs.realpathSync(required('GITHUB_WORKSPACE'));
  const temporaryRoot = fs.realpathSync(required('RUNNER_TEMP'));
  assert(
    temporaryRoot !== workspace &&
      !temporaryRoot.startsWith(workspace + path.sep),
    'RUNNER_TEMP debe quedar fuera del checkout.',
  );
  process.chdir(workspace);

  const outputFile = required('GITHUB_OUTPUT');
  const outputStat = fs.lstatSync(outputFile);
  assert(
    outputStat.isFile() &&
      !outputStat.isSymbolicLink() &&
      outputStat.uid === process.getuid(),
    'GITHUB_OUTPUT debe ser un archivo propio y verificable.',
  );

  const source = {
    repository: required('GITHUB_REPOSITORY'),
    sha: required('GITHUB_SHA'),
    ref: required('GITHUB_REF'),
    event: required('GITHUB_EVENT_NAME'),
    runId: required('GITHUB_RUN_ID'),
    runAttempt: required('GITHUB_RUN_ATTEMPT'),
  };
  assert.match(source.sha, /^[a-f0-9]{40}$/);
  assert.match(source.runId, /^[1-9][0-9]*$/);
  assert.match(source.runAttempt, /^[1-9][0-9]*$/);
  assert.equal(run('git', ['rev-parse', 'HEAD']), source.sha);

  const project = required('NETGUARD_SMOKE_PROJECT');
  assert.match(project, /^netguard-smoke-[a-f0-9]{16}$/);

  const smokeRows = rows(
    path.join(required('NETGUARD_SMOKE_REPORT_DIR'), 'results.csv'),
    'check,result,pipeline_exit_code',
    3,
  );
  for (const name of ['http', 'websocket', 'auth']) {
    assert(smokeRows.includes(`${name},PASS,0`), `Smoke inválido: ${name}`);
  }

  const trivyDirectory = required('NETGUARD_TRIVY_REPORT_DIR');
  const trivyRows = rows(
    path.join(trivyDirectory, 'results.csv'),
    'component,image_id,scanner_exit,report_exit,result',
    2,
  );

  const images = {};
  for (const component of ['backend', 'frontend']) {
    const tag = `netguard-${component}:container-check`;
    const imageId = run('docker', [
      'image', 'inspect', '--format', '{{.Id}}', tag,
    ]);
    assert.match(imageId, /^sha256:[a-f0-9]{64}$/);
    assert(
      trivyRows.includes(`${component},${imageId},0,0,PASS`),
      `Trivy no acredita esta imagen: ${component}`,
    );

    const report = JSON.parse(fs.readFileSync(
      path.join(trivyDirectory, `${component}.json`), 'utf8',
    ));
    assert.equal(report.ArtifactType, 'container_image');
    assert.equal(report.Metadata?.ImageID, imageId);
    assert(Array.isArray(report.Results) && report.Results.length > 0);

    const containerId = run('docker', [
      'container', 'ls', '--quiet', '--no-trunc',
      '--filter', `label=com.docker.compose.project=${project}`,
      '--filter', `label=com.docker.compose.service=${component}`,
    ]);
    assert.match(containerId, /^[a-f0-9]{64}$/);
    assert.equal(
      run('docker', [
        'container', 'inspect', '--format', '{{.Image}}', containerId,
      ]),
      imageId,
      `El smoke utiliza otra imagen: ${component}`,
    );
    assert.equal(
      run('docker', [
        'image', 'inspect', '--format', '{{.Os}}/{{.Architecture}}', imageId,
      ]),
      'linux/amd64',
    );

    images[component] = {
      imageId,
      sourceTag: tag,
      smokeContainerId: containerId,
      archive: `${component}.tar`,
    };
  }

  const directory = fs.mkdtempSync(
    path.join(temporaryRoot, 'netguard-tested-images-'),
  );

  for (const image of Object.values(images)) {
    run('docker', [
      'image', 'save', '--output',
      path.join(directory, image.archive), image.imageId,
    ]);
  }

  const manifest = {
    schemaVersion: 1,
    source,
    platform: 'linux/amd64',
    trivyImage: required('NETGUARD_TRIVY_IMAGE'),
    images,
  };
  fs.writeFileSync(
    path.join(directory, 'manifest.json'),
    JSON.stringify(manifest, null, 2) + '\n',
    { flag: 'wx', mode: 0o600 },
  );

  const checksums = run('sha256sum', [
    'backend.tar', 'frontend.tar', 'manifest.json',
  ], { cwd: directory });
  fs.writeFileSync(
    path.join(directory, 'SHA256SUMS'),
    checksums + '\n',
    { flag: 'wx', mode: 0o600 },
  );
  console.log(run('sha256sum', ['--check', 'SHA256SUMS'], {
    cwd: directory,
  }));

  fs.appendFileSync(outputFile, `directory=${directory}\n`);
  console.log(JSON.stringify(manifest, null, 2));
} catch (error) {
  console.error('Exportación de imágenes fallida: ' + error.message);
  process.exitCode = 1;
}