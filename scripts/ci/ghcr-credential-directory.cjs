'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

function absolutePath(value) {
  assert(
    typeof value === 'string' &&
      path.isAbsolute(value) &&
      !/[\r\n]/.test(value),
    'Se requiere una ruta absoluta válida.',
  );
  return path.resolve(value);
}

function ownedDirectory(directory, mode) {
  const info = fs.lstatSync(directory);

  assert(
    info.isDirectory() && !info.isSymbolicLink(),
    'Se requiere un directorio real.',
  );
  assert.equal(info.uid, process.getuid(), 'El directorio pertenece a otro usuario.');
  assert.equal(
    fs.realpathSync(directory),
    directory,
    'La ruta contiene enlaces simbólicos.',
  );

  if (mode !== undefined) {
    assert.equal(info.mode & 0o7777, mode, 'Permisos de directorio incorrectos.');
  }
}

function locations(root, workspace) {
  assert.equal(process.platform, 'linux', 'Las credenciales requieren Linux.');

  const temporaryRoot = absolutePath(root);
  const checkout = absolutePath(workspace);
  ownedDirectory(temporaryRoot);
  ownedDirectory(checkout);

  const relative = path.relative(checkout, temporaryRoot);
  assert(
    relative !== '' &&
      (
        relative === '..' ||
        relative.startsWith(`..${path.sep}`) ||
        path.isAbsolute(relative)
      ),
    'RUNNER_TEMP debe quedar fuera del checkout.',
  );

  return temporaryRoot;
}

function sessionPath(root, value) {
  const directory = absolutePath(value);

  assert.equal(
    path.dirname(directory),
    root,
    'La sesión debe ser hija directa de RUNNER_TEMP.',
  );
  assert.match(
    path.basename(directory),
    /^netguard-ghcr-[A-Za-z0-9]{6}$/,
    'Nombre de sesión inválido.',
  );

  return directory;
}

function verifyCredentialDirectory(root, workspace, value) {
  const temporaryRoot = locations(root, workspace);
  const directory = sessionPath(temporaryRoot, value);
  ownedDirectory(directory, 0o700);

  const config = fs.lstatSync(path.join(directory, 'config.json'));
  assert(
    config.isFile() && !config.isSymbolicLink(),
    'config.json debe ser un archivo regular.',
  );
  assert.equal(config.uid, process.getuid(), 'config.json pertenece a otro usuario.');
  assert.equal(config.mode & 0o7777, 0o600, 'Permisos de config.json incorrectos.');

  return directory;
}

function removeCredentialDirectory(root, workspace, value) {
  const temporaryRoot = locations(root, workspace);
  const directory = sessionPath(temporaryRoot, value);

  try {
    ownedDirectory(directory);
  } catch (error) {
    if (error.code === 'ENOENT') return;
    throw error;
  }

  // El destino absoluto, su padre, propietario y ausencia de enlaces
  // se verificaron antes de eliminar exclusivamente esta sesión.
  fs.chmodSync(directory, 0o700);
  fs.rmSync(directory, { recursive: true, force: false });
}

function createCredentialDirectory(root, workspace) {
  const temporaryRoot = locations(root, workspace);
  const directory = fs.mkdtempSync(
    path.join(temporaryRoot, 'netguard-ghcr-'),
  );

  try {
    fs.chmodSync(directory, 0o700);
    const config = path.join(directory, 'config.json');

    fs.writeFileSync(
      config,
      JSON.stringify({ auths: { 'ghcr.io': {} } }) + '\n',
      { flag: 'wx', mode: 0o600 },
    );
    fs.chmodSync(config, 0o600);

    return verifyCredentialDirectory(root, workspace, directory);
  } catch (error) {
    try {
      removeCredentialDirectory(root, workspace, directory);
    } catch (cleanupError) {
      throw new AggregateError(
        [error, cleanupError],
        'Fallaron la creación y la limpieza de la sesión Docker.',
      );
    }
    throw error;
  }
}

module.exports = {
  createCredentialDirectory,
  verifyCredentialDirectory,
  removeCredentialDirectory,
  validateReleaseLocations: locations,
};