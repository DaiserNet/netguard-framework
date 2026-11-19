// Run before starting EMQX. Changes only local .env, certificate and bootstrap files.
const fs = require('node:fs');
const { randomBytes, pbkdf2Sync, timingSafeEqual } = require('node:crypto');
const dotenv = require('dotenv');
const { ROOT, localPath, writePrivate, checkNodeId, ensureCertificates } = require('./generate-dev-certs.cjs');

function passwordHash(password, salt) {
  // EMQX uses JSON salt's literal UTF-8 bytes (an Erlang binary), NOT hex-decoded bytes.
  return pbkdf2Sync(password, Buffer.from(salt, 'utf8'), 100000, 32, 'sha256').toString('hex');
}
function bootstrapUsers(config, existing = []) {
  if (!Array.isArray(existing)) throw new Error('Existing bootstrap must be a JSON array');
  const identities = [['netguard-api', config.MQTT_PASSWORD], [config.MQTT_TEST_NODE_ID, config.MQTT_TEST_PASSWORD]];
  if (existing.some((user) => !user || !identities.some(([id]) => id === user.user_id)) ||
      new Set(existing.map((user) => user.user_id)).size !== existing.length) {
    throw new Error('Bootstrap contains other or duplicate identities; reconcile it explicitly');
  }
  return identities.map(([user_id, password]) => {
    const old = existing.find((user) => user.user_id === user_id);
    if (old) {
      if (typeof old.salt !== 'string' || !/^[a-f0-9]{32,128}$/i.test(old.salt) ||
          typeof old.password_hash !== 'string' || !/^[a-f0-9]{64}$/i.test(old.password_hash) || old.is_superuser !== false ||
          Object.keys(old).some((key) => !['user_id', 'password_hash', 'salt', 'is_superuser'].includes(key)) ||
          !timingSafeEqual(Buffer.from(old.password_hash, 'hex'), Buffer.from(passwordHash(password, old.salt), 'hex'))) {
        throw new Error('Bootstrap credentials differ from .env or are unsafe; existing broker users require explicit reconciliation');
      }
      return old;
    }
    const salt = randomBytes(24).toString('hex');
    return { user_id, password_hash: passwordHash(password, salt), salt, is_superuser: false };
  });
}
function setup({ root = ROOT } = {}) {
  const envFile = localPath(root, '.env');
  const example = localPath(root, '.env.example');
  const original = fs.existsSync(envFile) ? fs.readFileSync(envFile, 'utf8') : fs.existsSync(example) ? fs.readFileSync(example, 'utf8') : '';
  const config = dotenv.parse(original);
  const defaults = {
    EMQX_NODE_COOKIE: randomBytes(32).toString('hex'),
    MQTT_ENABLED: 'true', MQTT_URL: 'mqtts://localhost:8883', MQTT_CLIENT_ID: 'netguard-api-local',
    MQTT_CA_PATH: 'certs/ca.crt', MQTT_CERT_PATH: 'certs/api.crt', MQTT_KEY_PATH: 'certs/api.key',
    MQTT_USERNAME: 'netguard-api', MQTT_PASSWORD: randomBytes(32).toString('hex'),
    MQTT_TEST_NODE_ID: 'esp32-test-001', MQTT_TEST_PASSWORD: randomBytes(32).toString('hex'),
    MQTT_TEST_CERT_PATH: 'certs/test-node.crt', MQTT_TEST_KEY_PATH: 'certs/test-node.key',
  };
  const additions = [];
  for (const [key, value] of Object.entries(defaults)) {
    if (!config[key]?.trim()) {
      config[key] = value;
      additions.push(key + '=' + value);
    }
  }
  if (config.MQTT_USERNAME !== 'netguard-api') throw new Error('MQTT_USERNAME must match the API certificate CN: netguard-api');
  checkNodeId(config.MQTT_TEST_NODE_ID);
  if (config.MQTT_PASSWORD === config.MQTT_TEST_PASSWORD) throw new Error('API and test-node passwords must differ for identity-spoof checks');
  let broker;
  try { broker = new URL(config.MQTT_URL); } catch { throw new Error('MQTT_URL is invalid'); }
  if (broker.protocol !== 'mqtts:' || !broker.hostname || broker.username || broker.password || broker.search || broker.hash ||
      !['', '/'].includes(broker.pathname)) throw new Error('MQTT_URL must be mqtts://host:port without credentials or a path');
  const bootstrap = localPath(root, 'infra/emqx/local/auth-bootstrap.json');
  let previous = [];
  if (fs.existsSync(bootstrap)) {
    try { previous = JSON.parse(fs.readFileSync(bootstrap, 'utf8')); } catch { throw new Error('Existing bootstrap JSON is invalid'); }
  }
  const users = bootstrapUsers(config, previous);
  ensureCertificates({ root, config, nodeId: config.MQTT_TEST_NODE_ID });
  // Last assignment wins in dotenv/Compose. Appending handles even quoted multiline blanks,
  // preserving useful values, comments and formatting without rewriting unrelated settings.
  const newline = original.includes('\r\n') ? '\r\n' : '\n';
  const updated = additions.length ? original + (original && !original.endsWith('\n') ? newline : '') +
    '# Local MQTT credentials and missing defaults (generated; keep private).' + newline + additions.join(newline) + newline : original;
  if (!fs.existsSync(envFile) || updated !== original) writePrivate(envFile, updated);
  else fs.chmodSync(envFile, 0o600);
  const encoded = JSON.stringify(users, null, 2) + '\n';
  if (!fs.existsSync(bootstrap) || fs.readFileSync(bootstrap, 'utf8') !== encoded) writePrivate(bootstrap, encoded);
  else fs.chmodSync(bootstrap, 0o600);
  return config;
}
module.exports = { setup, bootstrapUsers, passwordHash };
if (require.main === module) {
  try {
    const config = setup();
    console.log('MQTT lab ready: certificates validated, credentials preserved/generated, PBKDF2 bootstrap verified.');
    console.log('Bootstrap seeds users only at authenticator creation; it does not update existing broker credentials.');
    console.log('Private files use owner-only POSIX modes; Windows inherits directory ACLs. Ensure EMQX can read its mounted files.');
    if (localPath(ROOT, config.MQTT_CA_PATH) !== localPath(ROOT, 'certs/ca.crt')) {
      console.log('Custom MQTT_CA_PATH preserved; Compose mounts certs/ca.crt. Align the broker CA before running the lab.');
    }
    if (config.MQTT_ENABLED !== 'true') console.log('MQTT_ENABLED was preserved; enable it for the backend lab run.');
  } catch (error) {
    console.error('MQTT lab setup failed: ' + (error.code ? 'file access failed' : error.message));
    process.exitCode = 1;
  }
}
