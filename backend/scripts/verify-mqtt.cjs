// Script de Verificación de Conectividad MQTT sobre TLS
require('reflect-metadata');
const fs = require('node:fs');
const path = require('node:path');
const tls = require('node:tls');
const net = require('node:net');
const { randomBytes } = require('node:crypto');
const { connect } = require('mqtt');
const { ROOT, localPath } = require('./generate-dev-certs.cjs');

const envPath = path.join(ROOT, '.env');
if (!fs.existsSync(envPath)) {
  console.error('❌ Falta archivo .env en backend. Ejecuta npm run mqtt:setup primero.');
  process.exit(1);
}

const config = require('dotenv').parse(fs.readFileSync(envPath, 'utf8'));

async function testConnection(description, options, expectSuccess) {
  process.stdout.write(`• Probando: ${description}... `);

  return new Promise((resolve, reject) => {
    let settled = false;
    const client = connect(config.MQTT_URL, {
      protocolVersion: 5,
      clean: true,
      connectTimeout: 5000,
      reconnectPeriod: 0,
      ...options,
    });

    const timeout = setTimeout(() => {
      if (!settled) {
        settled = true;
        client.end(true);
        if (!expectSuccess) {
          console.log('✅ RECHAZADO (Timeout esperado)');
          resolve();
        } else {
          console.log('❌ FALLÓ (Timeout de conexión)');
          reject(new Error('Timeout de conexión'));
        }
      }
    }, 6000);

    client.on('connect', () => {
      if (!settled) {
        settled = true;
        clearTimeout(timeout);
        client.end(true);
        if (expectSuccess) {
          console.log('✅ CONECTADO');
          resolve();
        } else {
          console.log('❌ FALLÓ (Se esperaba rechazo y fue aceptado)');
          reject(new Error('Conexión aceptada indebidamente'));
        }
      }
    });

    client.on('error', (err) => {
      if (!settled) {
        settled = true;
        clearTimeout(timeout);
        client.end(true);
        if (!expectSuccess) {
          console.log(`✅ RECHAZADO (${err.message})`);
          resolve();
        } else {
          console.log(`❌ FALLÓ (${err.message})`);
          reject(err);
        }
      }
    });
  });
}

async function verifyPlaintextRejected() {
  process.stdout.write('• Probando que el puerto de texto plano (1883) esté cerrado... ');
  return new Promise((resolve) => {
    const socket = new net.Socket();
    socket.setTimeout(2000);
    socket.connect(1883, '127.0.0.1', () => {
      console.log('❌ FALLÓ (Puerto 1883 está abierto sin cifrado)');
      socket.destroy();
      process.exit(1);
    });
    socket.on('error', () => {
      console.log('✅ CERRADO / BLOQUEADO (Correcto)');
      resolve();
    });
    socket.on('timeout', () => {
      console.log('✅ CERRADO / TIMEOUT (Correcto)');
      socket.destroy();
      resolve();
    });
  });
}

async function run() {
  console.log('=== Verificación de Criterios de Aceptación HU-004 / NE-42 ===\n');

  const ca = fs.readFileSync(localPath(ROOT, config.MQTT_CA_PATH));
  const apiCert = fs.readFileSync(localPath(ROOT, config.MQTT_CERT_PATH));
  const apiKey = fs.readFileSync(localPath(ROOT, config.MQTT_KEY_PATH));

  // Criterio 1: Cliente autorizado con mTLS y credenciales válidas
  await testConnection(
    'Criterio 1: Cliente API autorizado con certificados mTLS y credenciales válidas',
    {
      ca,
      cert: apiCert,
      key: apiKey,
      username: config.MQTT_USERNAME,
      password: config.MQTT_PASSWORD,
      rejectUnauthorized: true,
    },
    true,
  );

  // Criterio 2: Rechazo sin credenciales válidas
  await testConnection(
    'Criterio 2a: Rechazo con contraseña incorrecta',
    {
      ca,
      cert: apiCert,
      key: apiKey,
      username: config.MQTT_USERNAME,
      password: 'PASSWORD_INCORRECTA_999',
      rejectUnauthorized: true,
    },
    false,
  );

  // Criterio 2b: Rechazo sin certificado de cliente (mTLS obligatorio)
  await testConnection(
    'Criterio 2b: Rechazo sin certificado cliente TLS',
    {
      ca,
      username: config.MQTT_USERNAME,
      password: config.MQTT_PASSWORD,
      rejectUnauthorized: true,
    },
    false,
  );

  // Criterio 3: Verificación de que no existen oyentes no cifrados en texto plano
  await verifyPlaintextRejected();

  console.log('\n🎉 Todos los criterios de aceptación de HU-004 / NE-42 han sido verificados con éxito.');
}

run().catch((err) => {
  console.error('\n❌ Error durante la verificación:', err.message);
  process.exit(1);
});
