// Simulador de Sonda ESP32 para Pruebas del Backend NetGuard
const fs = require('node:fs');
const path = require('node:path');
const { connect } = require('mqtt');
const { ROOT, localPath } = require('./generate-dev-certs.cjs');

const envPath = path.join(ROOT, '.env');
if (!fs.existsSync(envPath)) {
  console.error('❌ Falta archivo .env en backend');
  process.exit(1);
}

const config = require('dotenv').parse(fs.readFileSync(envPath, 'utf8'));

const nodeId = process.argv[2] || config.MQTT_TEST_NODE_ID || 'esp32-test-001';
console.log(`\n======================================================`);
console.log(`📡 [ESP32 Simulator] Iniciando sonda virtual: ${nodeId}`);
console.log(`======================================================\n`);

const ca = fs.readFileSync(localPath(ROOT, config.MQTT_CA_PATH));
const cert = fs.readFileSync(localPath(ROOT, config.MQTT_TEST_CERT_PATH || 'certs/test-node.crt'));
const key = fs.readFileSync(localPath(ROOT, config.MQTT_TEST_KEY_PATH || 'certs/test-node.key'));

const client = connect(config.MQTT_URL, {
  protocolVersion: 5,
  clean: true,
  connectTimeout: 5000,
  reconnectPeriod: 2000,
  ca,
  cert,
  key,
  clientId: `sim-${nodeId}`,
  username: nodeId,
  password: config.MQTT_TEST_PASSWORD,
  rejectUnauthorized: true,
});

const heartbeatTopic = `netguard/nodes/${nodeId}/heartbeat`;
const commandTopic = `netguard/nodes/${nodeId}/command`;

let heartbeatInterval = null;

client.on('connect', () => {
  console.log(`✅ Conectado exitosamente al Broker EMQX (Puerto 8883) como '${nodeId}'`);
  
  // 1. Suscribirse al canal de comandos
  client.subscribe(commandTopic, { qos: 1 }, (err) => {
    if (err) {
      console.error(`❌ Error al suscribirse a ${commandTopic}:`, err.message);
      return;
    }
    console.log(`📥 Suscrito al tópico de comandos: ${commandTopic}`);
    console.log(`⏳ Esperando órdenes de auditoría despachadas por el Backend...`);
  });

  // 2. Enviar primer heartbeat
  sendHeartbeat();

  // 3. Programar heartbeats periódicos cada 4 segundos (< timeout de 15s)
  heartbeatInterval = setInterval(sendHeartbeat, 4000);
});

function sendHeartbeat() {
  const payload = JSON.stringify({
    nodeId,
    status: 'ACTIVE',
    firmwareVersion: '1.2.0',
    timestamp: new Date().toISOString(),
  });

  client.publish(heartbeatTopic, payload, { qos: 1 }, (err) => {
    if (err) {
      console.error(`❌ Error al publicar heartbeat:`, err.message);
    } else {
      process.stdout.write(`💓 [Heartbeat] Estado ACTIVE emitido para '${nodeId}' a las ${new Date().toLocaleTimeString()}\r`);
    }
  });
}

client.on('message', (topic, message) => {
  if (topic === commandTopic) {
    console.log(`\n\n🎯 ======================================================`);
    console.log(`🔔 ¡ORDEN DE AUDITORÍA RECIBIDA DESDE EL BACKEND!`);
    console.log(`Tópico MQTT: ${topic}`);
    try {
      const data = JSON.parse(message.toString());
      console.log(`Datos del Comando:`, JSON.stringify(data, null, 2));
      console.log(`------------------------------------------------------`);
      console.log(`🎯 IP Real Objetivo Resuelta: ${data.targetIp}`);
      console.log(`🎯 Puerto: ${data.port} | Protocolo: ${data.protocol}`);
      console.log(`🎯 Vector de Prueba: ${data.vector}`);
      console.log(`🎯 ID de Ejecución: ${data.executionId}`);
      console.log(`======================================================\n`);
    } catch {
      console.log(`Payload (raw):`, message.toString());
    }
  }
});

client.on('error', (err) => {
  console.error(`❌ Error en cliente MQTT:`, err.message);
});

client.on('close', () => {
  if (heartbeatInterval) clearInterval(heartbeatInterval);
});

process.on('SIGINT', () => {
  console.log('\n🛑 Deteniendo simulador de sonda...');
  if (heartbeatInterval) clearInterval(heartbeatInterval);
  client.end(true, () => process.exit(0));
});
