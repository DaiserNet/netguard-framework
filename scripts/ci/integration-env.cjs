'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { randomBytes } = require('node:crypto');

function check(condition, message) {
  if (!condition) throw new Error(message);
}

try {
  const env = process.env;

  check(
    env.GITHUB_ACTIONS === 'true' && env.RUNNER_OS === 'Linux',
    'Este script requiere GitHub Actions en Linux.',
  );

  for (const name of [
    'GITHUB_REPOSITORY_ID',
    'GITHUB_RUN_ID',
    'GITHUB_RUN_ATTEMPT',
  ]) {
    check(/^[0-9]+$/.test(env[name] ?? ''), 'Identificador de ejecución inválido.');
  }

  for (const name of [
    'RUNNER_TEMP',
    'GITHUB_ENV',
    'NETGUARD_INTEGRATION_DIR',
    'NETGUARD_BACKEND_DIR',
  ]) {
    check(
      typeof env[name] === 'string' &&
        env[name].length > 0 &&
        !/[\r\n]/.test(env[name]),
      'Falta una variable de contexto válida.',
    );
  }

  const project =
    `netguard-ci-it-${env.GITHUB_REPOSITORY_ID}` +
    `-${env.GITHUB_RUN_ID}-${env.GITHUB_RUN_ATTEMPT}`;
  const context = path.join(fs.realpathSync(env.RUNNER_TEMP), project);
  const backend = path.join(context, 'backend');

  check(env.NETGUARD_INTEGRATION_DIR === context, 'Contexto inesperado.');
  check(env.NETGUARD_BACKEND_DIR === backend, 'Directorio del backend inesperado.');
  check(env.COMPOSE_PROJECT_NAME === project, 'Proyecto Compose inesperado.');

  for (const directory of [context, backend]) {
    const stat = fs.lstatSync(directory);
    check(
      stat.isDirectory() &&
        !stat.isSymbolicLink() &&
        stat.uid === process.getuid() &&
        fs.realpathSync(directory) === directory,
      'El directorio temporal no es propio y verificable.',
    );
  }

  const marker = path.join(context, '.netguard-ci-project');
  const markerStat = fs.lstatSync(marker);
  check(
    markerStat.isFile() &&
      !markerStat.isSymbolicLink() &&
      markerStat.uid === process.getuid() &&
      fs.readFileSync(marker, 'utf8').trim() === project,
    'El marcador no corresponde a esta ejecución.',
  );

  const githubEnvStat = fs.lstatSync(env.GITHUB_ENV);
  check(
    githubEnvStat.isFile() && !githubEnvStat.isSymbolicLink(),
    'GITHUB_ENV no es un archivo regular.',
  );

  const secret = () => randomBytes(32).toString('hex');
  const postgresPassword = secret();

  const values = {
    NODE_ENV: 'test',
    HOST: '127.0.0.1',
    PORT: '3000',
    CORS_ORIGINS: 'http://localhost:4200',
    DATABASE_URL:
      `postgresql://netguard_ci:${postgresPassword}` +
      '@127.0.0.1:15432/netguard_ci',
    DATABASE_TIMEOUT_MS: '5000',
    NODE_HEARTBEAT_TIMEOUT_MS: '15000',
    NODE_HEARTBEAT_CHECK_INTERVAL_MS: '5000',
    LAB_BIND_ADDRESS: '127.0.0.1',
    POSTGRES_USER: 'netguard_ci',
    POSTGRES_PASSWORD: postgresPassword,
    POSTGRES_DB: 'netguard_ci',
    POSTGRES_PORT: '15432',
    EMQX_NODE_COOKIE: secret(),
    MQTT_PORT: '18883',
    MQTT_ENABLED: 'true',
    MQTT_URL: 'mqtts://127.0.0.1:18883',
    MQTT_CLIENT_ID: `netguard-ci-${env.GITHUB_RUN_ID}-${env.GITHUB_RUN_ATTEMPT}`,
    MQTT_CA_PATH: 'certs/ca.crt',
    MQTT_CERT_PATH: 'certs/api.crt',
    MQTT_KEY_PATH: 'certs/api.key',
    MQTT_USERNAME: 'netguard-api',
    MQTT_PASSWORD: secret(),
    MQTT_TEST_NODE_ID: `esp32-ci-${env.GITHUB_RUN_ID}-${env.GITHUB_RUN_ATTEMPT}`,
    MQTT_TEST_PASSWORD: secret(),
    MQTT_TEST_CERT_PATH: 'certs/test-node.crt',
    MQTT_TEST_KEY_PATH: 'certs/test-node.key',
    JWT_SECRET: secret(),
    JWT_EXPIRES_IN: '3600s',
    OPERATOR_USERNAME: '',
    OPERATOR_PASSWORD: '',
  };

  // Registrar las máscaras antes de utilizar secretos en otros pasos.
  for (const name of [
    'DATABASE_URL',
    'POSTGRES_PASSWORD',
    'EMQX_NODE_COOKIE',
    'MQTT_PASSWORD',
    'MQTT_TEST_PASSWORD',
    'JWT_SECRET',
  ]) {
    process.stdout.write(`::add-mask::${values[name]}\n`);
  }

  const template = fs.readFileSync(
    path.join(backend, '.env.example'),
    'utf8',
  ).replace(/\r\n/g, '\n');

  const assignments = Object.entries(values)
    .map(([name, value]) => `${name}=${value}`)
    .join('\n') + '\n';

  // Las últimas asignaciones sustituyen los valores del ejemplo.
  // La creación exclusiva impide sobrescribir un .env existente.
  fs.writeFileSync(
    path.join(backend, '.env'),
    template.trimEnd() + '\n\n# Temporary CI configuration\n' + assignments,
    { encoding: 'utf8', mode: 0o600, flag: 'wx' },
  );

  // Mantener las mismas variables en los pasos posteriores del job.
  fs.appendFileSync(env.GITHUB_ENV, assignments, {
    encoding: 'utf8',
    flag: fs.constants.O_WRONLY |
      fs.constants.O_APPEND |
      fs.constants.O_NOFOLLOW,
  });

  console.log('Configuración temporal de integración preparada.');
} catch (error) {
  const detail = error.code
    ? `Fallo de archivo o configuración: ${error.code}`
    : error.message;
  console.error(`ERROR: ${detail}`);
  process.exitCode = 1;
}