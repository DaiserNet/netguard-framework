export const MQTT_HEALTH = Symbol('MQTT_HEALTH');

export type MqttStatus = 'up' | 'down' | 'disabled';

export interface MqttHealthPort {
  /** Current connection state; never publishes or subscribes to business topics. */
  getConnectionStatus(): MqttStatus;
}
