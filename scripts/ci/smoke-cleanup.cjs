'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const {
  removeScratch,
} = require('../../backend/scripts/generate-dev-certs.cjs');

function check(condition, message) {
  if (!condition) throw new Error(message);
}

function docker(args) {
  const result = spawnSync('docker', args, {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 60000,
    maxBuffer: 1024 * 1024,
  });

  check(
    !result.error && result.status === 0,
    `Docker falló: ${args.slice(0, 2).join(' ')} ` +
      `(código ${result.error?.code ?? result.status}).`,
  );

  return result.stdout.trim();
}

try {
  const [project, suppliedContext, mode, ...extra] = process.argv.slice(2);

  check(
    extra.length === 0 && (mode === undefined || mode === '--check'),
    'Uso: node smoke-cleanup.cjs PROJECT CONTEXT [--check]',
  );
  check(
    /^netguard-smoke-[a-f0-9]{16}$/.test(project ?? ''),
    'Proyecto smoke inválido.',
  );
  check(
    typeof suppliedContext === 'string' && suppliedContext.length > 0,
    'Falta la carpeta temporal.',
  );

  const temporaryRoot = fs.realpathSync(os.tmpdir());
  const context = path.resolve(suppliedContext);

  function validateContextPath() {
    check(
      path.dirname(context) === temporaryRoot &&
        new RegExp(`^${project}-[A-Za-z0-9]{6}$`).test(path.basename(context)),
      'La carpeta no corresponde al contexto temporal esperado.',
    );
  }

  function validateContext() {
    validateContextPath();

    const directory = fs.lstatSync(context);
    check(
      directory.isDirectory() &&
        !directory.isSymbolicLink() &&
        fs.realpathSync(context) === context,
      'La carpeta temporal no es verificable.',
    );

    const marker = path.join(context, '.netguard-smoke-project');
    const markerStat = fs.lstatSync(marker);
    check(
      markerStat.isFile() &&
        !markerStat.isSymbolicLink() &&
        fs.readFileSync(marker, 'utf8').trim() === project,
      'El marcador no corresponde al proyecto.',
    );

    if (typeof process.getuid === 'function') {
      check(
        directory.uid === process.getuid() &&
          markerStat.uid === process.getuid(),
        'El contexto y el marcador deben pertenecer al usuario actual.',
      );
    }
  }

  function resources(kind) {
    const args = [kind, 'ls'];
    if (kind === 'container') args.push('--all');
    args.push(
      '--quiet',
      '--filter',
      `label=com.docker.compose.project=${project}`,
    );

    const output = docker(args);
    const items = output ? output.split(/\r?\n/) : [];

    for (const item of items) {
      check(
        kind === 'volume'
          ? item.startsWith(project + '_') && /^[a-zA-Z0-9_.-]+$/.test(item)
          : /^[a-f0-9]{12,64}$/.test(item),
        'Docker devolvió un identificador inesperado.',
      );
    }

    return items;
  }

  validateContextPath();

  const contextExists =
    fs.lstatSync(context, { throwIfNoEntry: false }) !== undefined;

  check(
    contextExists || mode === undefined,
    'El modo --check requiere un contexto existente y verificable.',
  );

  if (contextExists) validateContext();

  const containers = resources('container');
  const networks = resources('network');
  const volumes = resources('volume');

  if (!contextExists) {
    check(
      containers.length === 0 &&
        networks.length === 0 &&
        volumes.length === 0,
      'Hay recursos sin contexto verificable; requieren revisión.',
    );

    console.log('No hay contexto ni recursos pendientes para ' + project);
  } else if (mode === '--check') {
    console.log(JSON.stringify({
      project,
      context,
      containers: containers.length,
      networks: networks.length,
      volumes: volumes.length,
      mode: 'check',
    }));
  } else {
    for (const id of containers) {
      docker(['container', 'stop', '--timeout', '20', id]);
      docker(['container', 'rm', '--volumes', id]);
    }
    for (const id of networks) docker(['network', 'rm', id]);
    for (const name of volumes) docker(['volume', 'rm', name]);

    for (const kind of ['container', 'network', 'volume']) {
      check(resources(kind).length === 0, 'Quedan recursos Docker pendientes.');
    }

    validateContext();
    removeScratch(temporaryRoot, context);
    check(!fs.existsSync(context), 'La carpeta temporal sigue presente.');

    console.log('Limpieza completada para ' + project);
  }
} catch (error) {
  console.error('Limpieza smoke fallida: ' + error.message);
  process.exitCode = 1;
}