import { readFileSync } from 'node:fs';
import type { ConnectionOptions } from 'node:tls';
import type { IClientOptions } from 'mqtt';
import type { Environment } from '../../../config/environment';

/**
 * Construye las opciones de conexión segura MQTT sobre TLS mutuo (mTLS).
 * Valida la presencia de certificados PEM antes de intentar la conexión de red.
 */
export function createMqttOptions(
  config: Environment,
  readPem: (path: string) => Buffer = readFileSync,
): IClientOptions & ConnectionOptions {
  const read = (path: string | undefined): Buffer | undefined => {
    if (!path) return undefined;
    try {
      return readPem(path);
    } catch {
      throw new Error(`No se pudo leer el archivo de certificado/clave MQTT: ${path}`);
    }
  };

  return {
    protocolVersion: 5,
    protocol: 'mqtts',
    clientId: config.MQTT_CLIENT_ID,
    clean: true,
    connectTimeout: 10000,
    reconnectPeriod: 5000,
    reconnectOnConnackError: true,
    resubscribe: false,
    queueQoSZero: false,
    rejectUnauthorized: true,
    minVersion: 'TLSv1.2',
    ca: read(config.MQTT_CA_PATH),
    cert: read(config.MQTT_CERT_PATH),
    key: read(config.MQTT_KEY_PATH),
    username: config.MQTT_USERNAME || undefined,
    password: config.MQTT_PASSWORD || undefined,
  };
}
