'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  createCredentialDirectory,
  verifyCredentialDirectory,
  removeCredentialDirectory,
} = require('./ghcr-credential-directory.cjs');

assert.equal(process.platform, 'linux', 'Ejecutar estas pruebas en Linux.');

function fixture(t) {
  const temporaryRoot = fs.realpathSync(os.tmpdir());
  const base = fs.mkdtempSync(
    path.join(temporaryRoot, 'netguard-credential-test-'),
  );

  t.after(() => {
    assert.equal(path.dirname(base), temporaryRoot);
    assert.match(path.basename(base), /^netguard-credential-test-[A-Za-z0-9]{6}$/);
    const info = fs.lstatSync(base);
    assert(info.isDirectory() && !info.isSymbolicLink());
    assert.equal(info.uid, process.getuid());
    assert.equal(fs.realpathSync(base), base);
    fs.rmSync(base, { recursive: true, force: false });
  });

  const root = path.join(base, 'runner');
  const workspace = path.join(base, 'checkout');
  const outside = path.join(base, 'outside');

  for (const directory of [root, workspace, outside]) {
    fs.mkdirSync(directory, { mode: 0o700 });
  }

  return { base, root, workspace, outside };
}

test('crea una configuración privada propiedad del usuario actual', t => {
  const w = fixture(t);
  const directory = createCredentialDirectory(w.root, w.workspace);
  const config = path.join(directory, 'config.json');

  assert.equal(path.dirname(directory), w.root);
  assert.match(path.basename(directory), /^netguard-ghcr-[A-Za-z0-9]{6}$/);
  assert.equal(fs.statSync(directory).mode & 0o7777, 0o700);
  assert.equal(fs.statSync(config).mode & 0o7777, 0o600);
  assert.equal(fs.statSync(directory).uid, process.getuid());
  assert.equal(fs.statSync(config).uid, process.getuid());
  assert.deepEqual(
    JSON.parse(fs.readFileSync(config, 'utf8')),
    { auths: { 'ghcr.io': {} } },
  );
  assert.equal(
    verifyCredentialDirectory(w.root, w.workspace, directory),
    directory,
  );
});

test('limpia toda la sesión sin seguir enlaces hacia archivos externos', t => {
  const w = fixture(t);
  const directory = createCredentialDirectory(w.root, w.workspace);
  const sentinel = path.join(w.outside, 'keep.txt');
  fs.writeFileSync(sentinel, 'conservar');
  fs.writeFileSync(path.join(directory, 'config.json'), 'credencial-simulada');
  fs.mkdirSync(path.join(directory, 'nested'));
  fs.writeFileSync(path.join(directory, 'nested', 'temporary'), 'simulado');
  fs.symlinkSync(w.outside, path.join(directory, 'external'), 'dir');

  removeCredentialDirectory(w.root, w.workspace, directory);

  assert.equal(fs.existsSync(directory), false);
  assert.equal(fs.readFileSync(sentinel, 'utf8'), 'conservar');
  assert(fs.statSync(w.root).isDirectory());
  assert(fs.statSync(w.workspace).isDirectory());

  // La segunda limpieza acredita que la sesión ya no existe.
  removeCredentialDirectory(w.root, w.workspace, directory);
});

test('rechaza RUNNER_TEMP igual al checkout o contenido en él', t => {
  const w = fixture(t);
  const nested = path.join(w.workspace, 'runner');
  fs.mkdirSync(nested, { mode: 0o700 });

  for (const root of [w.workspace, nested]) {
    assert.throws(
      () => createCredentialDirectory(root, w.workspace),
      /fuera del checkout/,
    );
  }
  assert.deepEqual(fs.readdirSync(nested), []);
});

for (const field of ['root', 'workspace']) {
  test(`rechaza un enlace simbólico como ${field}`, t => {
    const w = fixture(t);
    const link = path.join(w.base, 'alias');
    fs.symlinkSync(w[field], link, 'dir');

    const root = field === 'root' ? link : w.root;
    const workspace = field === 'workspace' ? link : w.workspace;

    assert.throws(
      () => createCredentialDirectory(root, workspace),
      /directorio real/,
    );
    assert.deepEqual(fs.readdirSync(w.root), []);
  });
}

test('rechaza enlaces simbólicos en componentes anteriores de la ruta', t => {
  const w = fixture(t);
  const child = path.join(w.root, 'child');
  const alias = path.join(w.base, 'alias');
  fs.mkdirSync(child, { mode: 0o700 });
  fs.symlinkSync(w.root, alias, 'dir');

  assert.throws(
    () => createCredentialDirectory(path.join(alias, 'child'), w.workspace),
    /enlaces simbólicos/,
  );
  assert.deepEqual(fs.readdirSync(child), []);
});

for (const kind of ['root', 'workspace', 'outside', 'invalid-name']) {
  test(`impide limpiar un destino no autorizado: ${kind}`, t => {
    const w = fixture(t);
    let target;

    if (kind === 'root') target = w.root;
    if (kind === 'workspace') target = w.workspace;
    if (kind === 'outside') {
      target = path.join(w.outside, 'netguard-ghcr-Ab12CD');
      fs.mkdirSync(target, { mode: 0o700 });
    }
    if (kind === 'invalid-name') {
      target = path.join(w.root, 'conservar');
      fs.mkdirSync(target, { mode: 0o700 });
    }

    const sentinel = path.join(target, 'keep.txt');
    fs.writeFileSync(sentinel, 'conservar');

    assert.throws(() => removeCredentialDirectory(w.root, w.workspace, target));
    assert.equal(fs.readFileSync(sentinel, 'utf8'), 'conservar');
  });
}

test('rechaza una sesión que sea un enlace simbólico', t => {
  const w = fixture(t);
  const link = path.join(w.root, 'netguard-ghcr-Ab12CD');
  const sentinel = path.join(w.outside, 'keep.txt');
  fs.writeFileSync(sentinel, 'conservar');
  fs.symlinkSync(w.outside, link, 'dir');

  assert.throws(
    () => removeCredentialDirectory(w.root, w.workspace, link),
    /directorio real/,
  );
  assert(fs.lstatSync(link).isSymbolicLink());
  assert.equal(fs.readFileSync(sentinel, 'utf8'), 'conservar');
});

test('rechaza config.json simbólico y limpia sin borrar su destino', t => {
  const w = fixture(t);
  const directory = createCredentialDirectory(w.root, w.workspace);
  const config = path.join(directory, 'config.json');
  const sentinel = path.join(w.outside, 'keep.txt');
  fs.writeFileSync(sentinel, 'conservar');
  fs.unlinkSync(config);
  fs.symlinkSync(sentinel, config);

  assert.throws(
    () => verifyCredentialDirectory(w.root, w.workspace, directory),
    /archivo regular/,
  );
  removeCredentialDirectory(w.root, w.workspace, directory);
  assert.equal(fs.readFileSync(sentinel, 'utf8'), 'conservar');
});

for (const kind of ['directory', 'config']) {
  test(`rechaza permisos amplios en ${kind} y permite limpiar`, t => {
    const w = fixture(t);
    const directory = createCredentialDirectory(w.root, w.workspace);
    const target = kind === 'directory'
      ? directory
      : path.join(directory, 'config.json');
    fs.chmodSync(target, kind === 'directory' ? 0o755 : 0o644);

    assert.throws(
      () => verifyCredentialDirectory(w.root, w.workspace, directory),
      /Permisos/,
    );
    removeCredentialDirectory(w.root, w.workspace, directory);
    assert.equal(fs.existsSync(directory), false);
  });
}

test('bloquea un propietario distinto sin modificar la sesión', t => {
  const w = fixture(t);
  const directory = createCredentialDirectory(w.root, w.workspace);
  const original = fs.lstatSync;

  t.mock.method(fs, 'lstatSync', (value, ...args) => {
    const info = original(value, ...args);
    if (path.resolve(value) === directory) info.uid += 1;
    return info;
  });

  try {
    assert.throws(
      () => verifyCredentialDirectory(w.root, w.workspace, directory),
      /otro usuario/,
    );
    assert.throws(
      () => removeCredentialDirectory(w.root, w.workspace, directory),
      /otro usuario/,
    );
    assert(fs.existsSync(directory));
  } finally {
    t.mock.restoreAll();
  }
});

test('elimina la sesión parcial si falla la escritura de configuración', t => {
  const w = fixture(t);
  const failure = new Error('escritura fallida');
  t.mock.method(fs, 'writeFileSync', () => { throw failure; });

  try {
    assert.throws(
      () => createCredentialDirectory(w.root, w.workspace),
      error => error === failure,
    );
    assert.deepEqual(fs.readdirSync(w.root), []);
  } finally {
    t.mock.restoreAll();
  }
});

test('conserva ambos errores si también falla la limpieza', t => {
  const w = fixture(t);
  const first = new Error('escritura fallida');
  const second = new Error('limpieza fallida');
  t.mock.method(fs, 'writeFileSync', () => { throw first; });
  t.mock.method(fs, 'rmSync', () => { throw second; });

  try {
    assert.throws(
      () => createCredentialDirectory(w.root, w.workspace),
      error => {
        assert(error instanceof AggregateError);
        assert.equal(error.errors[0], first);
        assert.equal(error.errors[1], second);
        return true;
      },
    );
  } finally {
    t.mock.restoreAll();
  }
});