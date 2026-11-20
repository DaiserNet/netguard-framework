'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { randomBytes } = require('node:crypto');
const { setup } = require('../../backend/scripts/setup-mqtt-lab.cjs');
const {
  writePrivate,
  removeScratch,
} = require('../../backend/scripts/generate-dev-certs.cjs');

const temporaryRoot = fs.realpathSync(os.tmpdir());
let context;

try {
  if (process.env.GITHUB_ACTIONS === 'true') {
    if (process.platform !== 'linux' || process.env.RUNNER_OS !== 'Linux') {
      throw new Error('La preparación en Actions requiere Linux.');
    }

    for (const name of ['RUNNER_TEMP', 'GITHUB_WORKSPACE', 'GITHUB_ENV']) {
      const value = process.env[name];
      if (typeof value !== 'string' || !value || /[\r\n]/.test(value)) {
        throw new Error('Variable de contexto CI inválida: ' + name);
      }
    }

    if (fs.realpathSync(process.env.RUNNER_TEMP) !== temporaryRoot) {
      throw new Error('TMPDIR debe corresponder a RUNNER_TEMP.');
    }

    const workspace = fs.realpathSync(process.env.GITHUB_WORKSPACE);
    if (
      temporaryRoot === workspace ||
      temporaryRoot.startsWith(workspace + path.sep)
    ) {
      throw new Error('El contexto temporal debe quedar fuera del checkout.');
    }

    const envStat = fs.lstatSync(process.env.GITHUB_ENV);
    if (
      !envStat.isFile() ||
      envStat.isSymbolicLink() ||
      envStat.uid !== process.getuid()
    ) {
      throw new Error('GITHUB_ENV no es un archivo propio y verificable.');
    }

    fs.accessSync(process.env.GITHUB_ENV, fs.constants.W_OK);
  }

  const project = 'netguard-smoke-' + randomBytes(8).toString('hex');

  context = fs.mkdtempSync(path.join(temporaryRoot, project + '-'));
  fs.chmodSync(context, 0o700);

  fs.writeFileSync(
    path.join(context, '.netguard-smoke-project'),
    project + '\n',
    { flag: 'wx', mode: 0o600 },
  );

  if (process.env.GITHUB_ACTIONS === 'true') {
    const assignments = {
      NETGUARD_SMOKE_PROJECT: project,
      NETGUARD_SMOKE_DIR: context,
      NETGUARD_SMOKE_ENV_FILE: path.join(context, '.env'),
    };

    for (const value of Object.values(assignments)) {
      if (/[\r\n]/.test(value)) {
        throw new Error('Metadato temporal incompatible con GITHUB_ENV.');
      }
    }

    fs.appendFileSync(
      process.env.GITHUB_ENV,
      Object.entries(assignments)
        .map(([name, value]) => `${name}=${value}\n`)
        .join(''),
      { encoding: 'utf8', flag: 'a' },
    );
  }

  const secret = () => randomBytes(32).toString('hex');
  const postgresPassword = secret();

  const values = {
    NODE_ENV: 'production',
    HOST: '0.0.0.0',
    PORT: '3000',
    CORS_ORIGINS: 'http://localhost:4200',
    DATABASE_URL:
      `postgresql://netguard_smoke:${postgresPassword}` +
      '@postgres:5432/netguard_smoke',
    DATABASE_TIMEOUT_MS: '5000',
    POSTGRES_USER: 'netguard_smoke',
    POSTGRES_PASSWORD: postgresPassword,
    POSTGRES_DB: 'netguard_smoke',
    NETGUARD_SMOKE_OPERATOR_PASSWORD: secret(),
    JWT_SECRET: secret(),
    JWT_EXPIRES_IN: '3600s',
    MQTT_ENABLED: 'true',
    MQTT_URL: 'mqtts://emqx:8883',
    MQTT_CLIENT_ID: project + '-backend',
    MQTT_USERNAME: 'netguard-api',
    MQTT_TEST_NODE_ID: 'esp32-smoke-' + randomBytes(8).toString('hex'),
  };

  const envFile = path.join(context, '.env');

  writePrivate(
    envFile,
    Object.entries(values)
      .map(([key, value]) => `${key}=${value}`)
      .join('\n') + '\n',
  );

  setup({ root: context });

  // Mostrar únicamente metadatos; nunca credenciales ni contenido PEM.
  console.log(JSON.stringify({ project, context, envFile }));
} catch (error) {
  console.error('Preparación temporal fallida: ' + error.message);

  if (context) {
    try {
      removeScratch(temporaryRoot, context);
    } catch {
      console.error('No se pudo retirar la carpeta temporal: ' + context);
    }
  }

  process.exitCode = 1;
}