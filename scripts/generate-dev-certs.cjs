const { spawnSync } = require('node:child_process');
const { existsSync, mkdirSync, writeFileSync } = require('node:fs');
const { resolve, join } = require('node:path');
const { randomBytes } = require('node:crypto');

const root = resolve(__dirname, '..');
const directory = join(root, 'certs');
const candidates = [
  process.env.OPENSSL_BIN,
  'openssl',
  'C:/Program Files/Git/usr/bin/openssl.exe',
].filter(Boolean);
const openssl = candidates.find((file) => spawnSync(file, ['version'], { windowsHide: true, stdio: 'ignore' }).status === 0);
if (!openssl) throw new Error('OpenSSL is required. Install it or set OPENSSL_BIN.');

const names = ['ca.key', 'ca.crt', 'server.key', 'server.csr', 'server.crt', 'api.key', 'api.csr', 'api.crt', 'server.ext', 'api.ext'];
for (const name of names) {
  if (existsSync(join(directory, name))) throw new Error('Refusing to overwrite existing certificate material: ' + name);
}
mkdirSync(directory, { recursive: true });

function run(args) {
  const result = spawnSync(openssl, args, { cwd: directory, windowsHide: true, stdio: 'pipe' });
  if (result.status !== 0) throw new Error('OpenSSL failed: ' + (result.stderr?.toString() || result.error?.message));
}

writeFileSync(join(directory, 'server.ext'), 'basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature,keyEncipherment\nextendedKeyUsage=serverAuth\nsubjectAltName=DNS:localhost,DNS:emqx,IP:127.0.0.1\n', { flag: 'wx' });
writeFileSync(join(directory, 'api.ext'), 'basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature\nextendedKeyUsage=clientAuth\n', { flag: 'wx' });
run(['req', '-x509', '-newkey', 'rsa:3072', '-sha256', '-nodes', '-days', '365', '-subj', '/CN=NetGuard Local Development CA',
  '-addext', 'basicConstraints=critical,CA:TRUE', '-addext', 'keyUsage=critical,keyCertSign,cRLSign', '-keyout', 'ca.key', '-out', 'ca.crt']);
for (const [name, cn] of [['server', 'localhost'], ['api', 'netguard-api']]) {
  run(['req', '-new', '-newkey', 'rsa:2048', '-nodes', '-sha256', '-subj', '/CN=' + cn, '-keyout', name + '.key', '-out', name + '.csr']);
  run(['x509', '-req', '-in', name + '.csr', '-CA', 'ca.crt', '-CAkey', 'ca.key', '-set_serial', '0x' + randomBytes(16).toString('hex'),
    '-days', '90', '-sha256', '-extfile', name + '.ext', '-out', name + '.crt']);
}
console.log('Local CA, broker certificate and API certificate created in certs/. Never commit private keys.');
