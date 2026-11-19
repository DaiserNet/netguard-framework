// Creates isolated development settings once; never overwrites an existing .env.
const fs = require('node:fs');
const path = require('node:path');
const { randomBytes } = require('node:crypto');
const root = path.resolve(__dirname, '..');
const target = path.join(root, '.env');
if (!fs.existsSync(target)) {
  const password = randomBytes(24).toString('hex');
  const values = {
    NODE_ENV: 'development', HOST: '0.0.0.0', PORT: '3000',
    LAB_BIND_ADDRESS: '127.0.0.1', POSTGRES_PORT: '55432', POSTGRES_USER: 'netguard',
    POSTGRES_PASSWORD: password, POSTGRES_DB: 'netguard_android',
    DATABASE_URL: `postgresql://netguard:${password}@127.0.0.1:55432/netguard_android`,
    DATABASE_TIMEOUT_MS: '5000', CORS_ORIGINS: 'http://localhost:4200',
    JWT_SECRET: randomBytes(48).toString('hex'), JWT_EXPIRES_IN: '8h',
    OPERATOR_USERNAME: 'admin', OPERATOR_PASSWORD: randomBytes(18).toString('base64url'),
    MQTT_ENABLED: 'false', EMQX_NODE_COOKIE: randomBytes(32).toString('hex'),
  };
  fs.writeFileSync(target, Object.entries(values).map(([key, value]) => `${key}=${value}`).join('\n') + '\n', { flag: 'wx', mode: 0o600 });
  console.log('Configuración creada en backend/.env. Consulta OPERATOR_USERNAME y OPERATOR_PASSWORD para iniciar sesión.');
} else {
  console.log('Se conserva backend/.env existente.');
}
