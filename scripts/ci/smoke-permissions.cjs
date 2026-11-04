'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const {
  localPath,
} = require('../../backend/scripts/generate-dev-certs.cjs');

function run(command, args, env = process.env) {
  const result = spawnSync(command, args, {
    env,
    encoding: 'utf8',
    windowsHide: true,
    timeout: 60000,
    maxBuffer: 2 * 1024 * 1024,
  });

  assert(
    !result.error && result.status === 0,
    `Falló un comando requerido: ${path.basename(command)}`,
  );

  return result.stdout.trim();
}

try {
  assert(process.platform === 'linux', 'Este script requiere Linux');

  const [project, suppliedContext, ...extra] = process.argv.slice(2);
  assert(
    typeof project === 'string' &&
      typeof suppliedContext === 'string' &&
      extra.length === 0,
    'Uso: node smoke-permissions.cjs PROJECT CONTEXT',
  );

  // --check valida proyecto, ruta, propietario y marcador sin eliminar nada.
  const checked = JSON.parse(run(process.execPath, [
    path.join(__dirname, 'smoke-cleanup.cjs'),
    project,
    suppliedContext,
    '--check',
  ]));

  assert(
    checked.project === project && checked.mode === 'check',
    'No se confirmó el contexto smoke',
  );

  const context = checked.context;
  const childEnv = { ...process.env, NETGUARD_SMOKE_DIR: context };

  // La configuración puede contener secretos: capturar, nunca imprimir.
  const configuration = JSON.parse(run('docker', [
    'compose',
    '--project-name', project,
    '--env-file', path.join(context, '.env'),
    '--file', path.resolve(__dirname, '../../compose.smoke.yaml'),
    'config', '--format', 'json',
  ], childEnv));

  const probes = [
    ['backend', ['certs/api.key'], 3],
    ['emqx', [
      'certs/server.key',
      'infra/emqx/local/auth-bootstrap.json',
    ], 6],
  ];

  const containerArgs = [
    'run', '--rm',
    '--platform', 'linux/amd64',
    '--network', 'none',
    '--read-only',
    '--cap-drop', 'ALL',
    '--security-opt', 'no-new-privileges:true',
    '--label', `com.docker.compose.project=${project}`,
  ];

  for (const [name, privateFiles, expectedMounts] of probes) {
    const service = configuration.services[name];

    assert(
      service && !service.user,
      `${name}: revisar la selección del usuario efectivo`,
    );

    const imageId = run('docker', [
      'image', 'inspect', service.image, '--format', '{{.Id}}',
    ]);
    assert(/^sha256:[a-f0-9]{64}$/.test(imageId), 'ID de imagen inválido');

    const uidArgs = name === 'backend'
      ? [
        '--entrypoint', 'node', imageId, '-e',
        'process.stdout.write(String(process.geteuid()));',
      ]
      : ['--entrypoint', 'id', imageId, '-u'];
    const uid = run('docker', [...containerArgs, ...uidArgs]);

    assert(/^[0-9]+$/.test(uid) && Number(uid) > 0, `${name}: UID inválido`);

    for (const relative of privateFiles) {
      const file = localPath(context, relative);
      const stat = fs.lstatSync(file);

      assert(
        stat.isFile() &&
          !stat.isSymbolicLink() &&
          stat.uid === process.getuid() &&
          fs.realpathSync(file) === file &&
          (stat.mode & 0o007) === 0,
        `${name}: archivo privado no verificable`,
      );

      run('setfacl', ['-m', `u:${uid}:r--`, '--', file]);
    }

    const mounts = service.volumes.filter((mount) => mount.type === 'bind');
    assert(
      mounts.length === expectedMounts,
      `${name}: cambió el conjunto de archivos montados`,
    );

    const mountArgs = [];
    for (const mount of mounts) {
      assert(
        mount.read_only === true &&
          path.isAbsolute(mount.source) &&
          !mount.source.includes(',') &&
          !mount.target.includes(','),
        `${name}: montaje de lectura no verificable`,
      );

      const stat = fs.lstatSync(mount.source);
      assert(
        stat.isFile() &&
          !stat.isSymbolicLink() &&
          fs.realpathSync(mount.source) === mount.source,
        `${name}: origen del montaje no verificable`,
      );

      mountArgs.push(
        '--mount',
        `type=bind,src=${mount.source},dst=${mount.target},readonly`,
      );
    }

    if (name === 'backend') {
      const readCheck = [
        "const assert = require('node:assert/strict');",
        "const fs = require('node:fs');",
        'assert(process.geteuid() > 0);',
        'const files = process.argv.slice(1);',
        'assert(files.length > 0);',
        'for (const file of files) {',
        '  assert(fs.statSync(file).isFile());',
        '  assert(fs.readFileSync(file).length > 0);',
        '}',
      ].join('\n');

      run('docker', [
        ...containerArgs,
        ...mountArgs,
        '--entrypoint', 'node',
        imageId,
        '-e', readCheck,
        '--',
        ...mounts.map((mount) => mount.target),
      ]);
    } else {
      run('docker', [
        ...containerArgs,
        ...mountArgs,
        '--entrypoint', '/bin/sh',
        imageId,
        '-ec',
        'test "$(id -u)" -ne 0; ' +
          'for file in "$@"; do test -s "$file"; cat "$file" > /dev/null; done',
        'smoke-read-check',
        ...mounts.map((mount) => mount.target),
      ]);
    }

    console.log(`PASS: permisos y lectura de ${name}, UID ${uid}`);
  }

  console.log('Permisos Linux del smoke verificados.');
} catch (error) {
  if (error?.code === 'ERR_ASSERTION') {
    console.error(`FAIL: ${error.message}`);
  } else {
    console.error('FAIL: permisos smoke; detalles sensibles omitidos.');
  }
  process.exitCode = 1;
}