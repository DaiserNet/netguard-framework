// Emite certificados X.509 RSA para CA, EMQX Broker, Backend API y Sonda ESP32
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { X509Certificate, createPrivateKey, randomBytes } = require('node:crypto');

const ROOT = path.resolve(__dirname, '..');
const NODE_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]*(?![\s\S])/;

function checkNodeId(value) {
  if (typeof value !== 'string' || value.length > 50 || !NODE_ID.test(value) || value === 'netguard-api') {
    throw new Error('MQTT_TEST_NODE_ID debe cumplir la sintaxis de node_id y no puede ser netguard-api');
  }
}

function localPath(root, value) {
  const file = path.resolve(root, value);
  const relative = path.relative(root, file);
  if (!relative || relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) {
    throw new Error('Las rutas de certificados deben permanecer dentro del proyecto');
  }
  let current = root;
  for (const part of relative.split(path.sep)) {
    current = path.join(current, part);
    if (fs.existsSync(current) && fs.lstatSync(current).isSymbolicLink()) {
      throw new Error('Las rutas no pueden contener enlaces simbólicos');
    }
  }
  return file;
}

function writePrivate(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const temporary = file + '.' + randomBytes(8).toString('hex') + '.tmp';
  try {
    fs.writeFileSync(temporary, content, { flag: 'wx', mode: 0o600 });
    fs.renameSync(temporary, file);
    fs.chmodSync(file, 0o600);
  } finally {
    if (fs.existsSync(temporary)) fs.unlinkSync(temporary);
  }
}

function removeScratch(parent, directory) {
  const base = fs.realpathSync(parent);
  const target = fs.realpathSync(directory);
  const relative = path.relative(base, target);
  if (!relative || path.isAbsolute(relative) || relative === '..' || relative.startsWith('..' + path.sep) ||
      path.dirname(target) !== base || fs.lstatSync(directory).isSymbolicLink()) {
    throw new Error('Directorio temporal inválido para limpieza');
  }
  fs.rmSync(target, { recursive: true, force: true });
}

function opensslRunner() {
  const userAppData = process.env.LOCALAPPDATA || (process.env.USERPROFILE ? path.join(process.env.USERPROFILE, 'AppData', 'Local') : '');
  const candidateList = [
    process.env.OPENSSL_BIN,
    userAppData ? path.join(userAppData, 'Programs', 'Git', 'usr', 'bin', 'openssl.exe') : null,
    'C:/Program Files/Git/usr/bin/openssl.exe',
    'openssl',
  ].filter(Boolean);

  const binary = candidateList.find((candidate) => {
    try {
      const res = spawnSync(candidate, ['version'], { windowsHide: true, stdio: 'ignore', timeout: 10000 });
      return res.status === 0;
    } catch {
      return false;
    }
  });

  if (!binary) {
    throw new Error('OpenSSL es requerido para generar certificados; instala Git for Windows o define OPENSSL_BIN');
  }

  return (args) => {
    const result = spawnSync(binary, args, { windowsHide: true, stdio: 'pipe', timeout: 30000 });
    if (result.status !== 0) {
      throw new Error('Operación criptográfica de OpenSSL fallida');
    }
  };
}

function readPair(certFile, keyFile, cn, ca, purpose) {
  let certificate;
  try {
    certificate = new X509Certificate(fs.readFileSync(certFile));
    const key = createPrivateKey(fs.readFileSync(keyFile));
    const now = Date.now();
    if (!(Date.parse(certificate.validFrom) <= now && now < Date.parse(certificate.validTo))) throw new Error();
    if (!certificate.checkPrivateKey(key)) throw new Error();
    const actualCN = certificate.toLegacyObject().subject.CN;
    if (typeof actualCN !== 'string' || !actualCN || (cn && actualCN !== cn)) throw new Error();
    const issuer = ca || certificate;
    if (!certificate.checkIssued(issuer) || !certificate.verify(issuer.publicKey)) throw new Error();
    if (ca ? certificate.ca || !certificate.keyUsage?.includes(purpose) : !certificate.ca) throw new Error();
  } catch {
    throw new Error('El certificado falló la verificación de identidad, validez, firma o propósito');
  }
  return certificate;
}

function ensureCertificates({ root = ROOT, config = {}, nodeId } = {}) {
  root = path.resolve(root);
  if (nodeId !== undefined) checkNodeId(nodeId);
  const caFile = localPath(root, config.MQTT_CA_PATH || 'certs/ca.crt');
  const caKey = localPath(root, path.join(path.dirname(caFile), 'ca.key'));
  const pairs = [
    { cert: caFile, key: caKey },
    { cert: localPath(root, 'certs/server.crt'), key: localPath(root, 'certs/server.key'), cn: 'localhost', purpose: '1.3.6.1.5.5.7.3.1' },
    { cert: localPath(root, config.MQTT_CERT_PATH || 'certs/api.crt'), key: localPath(root, config.MQTT_KEY_PATH || 'certs/api.key'), cn: 'netguard-api', purpose: '1.3.6.1.5.5.7.3.2' },
  ];
  if (nodeId) {
    pairs.push({
      cert: localPath(root, config.MQTT_TEST_CERT_PATH || 'certs/test-node.crt'),
      key: localPath(root, config.MQTT_TEST_KEY_PATH || 'certs/test-node.key'),
      cn: nodeId,
      purpose: '1.3.6.1.5.5.7.3.2'
    });
  }

  for (const pair of pairs) {
    pair.exists = fs.existsSync(pair.cert);
    if (pair.exists !== fs.existsSync(pair.key)) {
      throw new Error('Par certificado/clave incompleto: ' + pair.cert);
    }
  }

  let ca = pairs[0].exists ? readPair(caFile, caKey) : undefined;
  for (const pair of pairs.slice(1).filter((pair) => pair.exists)) {
    readPair(pair.cert, pair.key, pair.cn, ca, pair.purpose);
  }

  if (pairs.some((pair) => !pair.exists)) {
    const run = opensslRunner();
    const scratchParent = localPath(root, 'certs');
    fs.mkdirSync(scratchParent, { recursive: true, mode: 0o700 });
    const scratch = fs.mkdtempSync(path.join(scratchParent, '.issuance-'));
    fs.chmodSync(scratch, 0o700);

    try {
      for (const [index, pair] of pairs.entries()) {
        if (pair.exists) continue;
        const key = path.join(scratch, index + '.key');
        const cert = path.join(scratch, index + '.crt');

        if (index === 0) {
          // Genera CA raíz autofirmada
          run([
            'req', '-x509', '-newkey', 'rsa:3072', '-sha256', '-nodes', '-days', '365',
            '-subj', '/CN=NetGuard Local Development CA',
            '-addext', 'basicConstraints=critical,CA:TRUE',
            '-addext', 'keyUsage=critical,keyCertSign,cRLSign',
            '-keyout', key, '-out', cert,
          ]);
        } else {
          // Genera certificado hoja firmado por la CA
          const days = Math.min(90, Math.floor((Date.parse(ca.validTo) - Date.now()) / 86400000));
          const csr = path.join(scratch, index + '.csr');
          const ext = path.join(scratch, index + '.ext');

          fs.writeFileSync(
            ext,
            'basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature' +
              (index === 1 ? ',keyEncipherment' : '') +
              '\nextendedKeyUsage=' +
              (index === 1
                ? 'serverAuth\nsubjectAltName=DNS:localhost,DNS:emqx,DNS:emqx.netguard.local,IP:127.0.0.1'
                : 'clientAuth') +
              '\n',
            { mode: 0o600 },
          );

          run(['req', '-new', '-newkey', 'rsa:2048', '-nodes', '-sha256', '-subj', '/CN=' + pair.cn, '-keyout', key, '-out', csr]);
          run([
            'x509', '-req', '-in', csr, '-CA', caFile, '-CAkey', caKey,
            '-set_serial', '0x' + randomBytes(16).toString('hex'),
            '-days', String(days), '-sha256', '-extfile', ext, '-out', cert,
          ]);
        }

        readPair(cert, key, pair.cn, index ? ca : undefined, pair.purpose);
        fs.mkdirSync(path.dirname(pair.cert), { recursive: true, mode: 0o700 });
        fs.mkdirSync(path.dirname(pair.key), { recursive: true, mode: 0o700 });
        fs.chmodSync(key, 0o600);
        fs.copyFileSync(key, pair.key, fs.constants.COPYFILE_EXCL);
        fs.copyFileSync(cert, pair.cert, fs.constants.COPYFILE_EXCL);
        if (index === 0) ca = readPair(pair.cert, pair.key);
      }
    } finally {
      removeScratch(scratchParent, scratch);
    }
  }

  return pairs;
}

module.exports = { ROOT, checkNodeId, localPath, writePrivate, readPair, ensureCertificates, opensslRunner };

if (require.main === module) {
  try {
    const env = path.join(ROOT, '.env');
    ensureCertificates({ config: fs.existsSync(env) ? require('dotenv').parse(fs.readFileSync(env)) : {} });
    console.log('✅ Certificados CA, Servidor y Cliente API verificados / generados exitosamente.');
  } catch (error) {
    console.error('❌ Error en configuración de certificados:', error.message);
    process.exitCode = 1;
  }
}
