// Genera contraseñas criptográficas, sincroniza .env y emite bootstrap de EMQX
const fs = require('node:fs');
const path = require('node:path');
const { randomBytes, pbkdf2Sync, timingSafeEqual } = require('node:crypto');
const dotenv = require('dotenv');
const { ROOT, localPath, writePrivate, checkNodeId, ensureCertificates } = require('./generate-dev-certs.cjs');

function passwordHash(password, salt) {
  return pbkdf2Sync(password, Buffer.from(salt, 'utf8'), 100000, 32, 'sha256').toString('hex');
}

function bootstrapUsers(config, existing = []) {
  if (!Array.isArray(existing)) throw new Error('El archivo bootstrap existente debe ser un arreglo JSON');
  const identities = [
    ['netguard-api', config.MQTT_PASSWORD],
    [config.MQTT_TEST_NODE_ID, config.MQTT_TEST_PASSWORD],
  ];

  return identities.map(([user_id, password]) => {
    const old = existing.find((user) => user.user_id === user_id);
    if (old && old.salt && old.password_hash) {
      if (timingSafeEqual(Buffer.from(old.password_hash, 'hex'), Buffer.from(passwordHash(password, old.salt), 'hex'))) {
        return old;
      }
    }
    const salt = randomBytes(24).toString('hex');
    return { user_id, password_hash: passwordHash(password, salt), salt, is_superuser: false };
  });
}

function setup({ root = ROOT } = {}) {
  const envFile = localPath(root, '.env');
  const example = localPath(root, '.env.example');
  const original = fs.existsSync(envFile)
    ? fs.readFileSync(envFile, 'utf8')
    : fs.existsSync(example)
      ? fs.readFileSync(example, 'utf8')
      : '';
  const config = dotenv.parse(original);

  const defaults = {
    NODE_ENV: 'development',
    HOST: '127.0.0.1',
    PORT: '3000',
    CORS_ORIGINS: 'http://localhost:4200',
    LAB_BIND_ADDRESS: '127.0.0.1',
    POSTGRES_USER: 'netguard',
    POSTGRES_PASSWORD: 'netguard_dev_secret',
    POSTGRES_DB: 'netguard',
    POSTGRES_PORT: '5433',
    DATABASE_URL: 'postgresql://netguard:netguard_dev_secret@127.0.0.1:5433/netguard?schema=public',
    DATABASE_TIMEOUT_MS: '5000',
    NODE_HEARTBEAT_TIMEOUT_MS: '15000',
    NODE_HEARTBEAT_CHECK_INTERVAL_MS: '5000',
    EMQX_NODE_COOKIE: randomBytes(32).toString('hex'),
    MQTT_PORT: '8883',
    MQTT_ENABLED: 'true',
    MQTT_URL: 'mqtts://localhost:8883',
    MQTT_CLIENT_ID: 'netguard-api-local',
    MQTT_CA_PATH: 'certs/ca.crt',
    MQTT_CERT_PATH: 'certs/api.crt',
    MQTT_KEY_PATH: 'certs/api.key',
    MQTT_USERNAME: 'netguard-api',
    MQTT_PASSWORD: randomBytes(32).toString('hex'),
    MQTT_TEST_NODE_ID: 'esp32-test-001',
    MQTT_TEST_PASSWORD: randomBytes(32).toString('hex'),
    MQTT_TEST_CERT_PATH: 'certs/test-node.crt',
    MQTT_TEST_KEY_PATH: 'certs/test-node.key',
    JWT_SECRET: 'super_secret_jwt_key_netguard_tesina_2026_dev',
    JWT_EXPIRES_IN: '3600s',
    OPERATOR_USERNAME: 'admin',
    OPERATOR_PASSWORD: 'AdminNetGuard2026!',
  };

  const additions = [];
  for (const [key, value] of Object.entries(defaults)) {
    if (!config[key]?.trim() || (key === 'JWT_SECRET' && config[key].trim().length < 32)) {
      config[key] = value;
      additions.push(`${key}=${value}`);
    }
  }

  checkNodeId(config.MQTT_TEST_NODE_ID);
  const bootstrapPath = localPath(root, 'infra/emqx/local/auth-bootstrap.json');
  let previous = [];
  if (fs.existsSync(bootstrapPath)) {
    try {
      previous = JSON.parse(fs.readFileSync(bootstrapPath, 'utf8'));
    } catch {
      // Recrea si está dañado
    }
  }

  const users = bootstrapUsers(config, previous);
  ensureCertificates({ root, config, nodeId: config.MQTT_TEST_NODE_ID });

  const newline = original.includes('\r\n') ? '\r\n' : '\n';
  const updated = additions.length
    ? original +
      (original && !original.endsWith('\n') ? newline : '') +
      '# Credenciales MQTT locales autogeneradas' +
      newline +
      additions.join(newline) +
      newline
    : original;

  writePrivate(envFile, updated);
  writePrivate(bootstrapPath, JSON.stringify(users, null, 2) + '\n');

  return config;
}

module.exports = { setup, bootstrapUsers, passwordHash };

if (require.main === module) {
  try {
    const config = setup();
    console.log('✅ Laboratorio MQTT configurado: certificados emitidos, .env actualizado y credenciales PBKDF2 preparadas.');
  } catch (error) {
    console.error('❌ Error en setup del laboratorio MQTT:', error.message);
    process.exitCode = 1;
  }
}
