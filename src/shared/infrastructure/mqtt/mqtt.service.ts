import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { connect, type MqttClient } from 'mqtt';
import { Environment } from '../../../config/environment';
import { createMqttOptions } from './mqtt.options';
import type { MqttHealthPort, MqttStatus } from '../../../modules/health/application/ports/mqtt-health.port';

@Injectable()
export class MqttService implements OnModuleInit, OnModuleDestroy, MqttHealthPort {
  private readonly logger = new Logger(MqttService.name);
  private client?: MqttClient;

  constructor(private readonly config: ConfigService<Environment, true>) {}

  onModuleInit(): void {
    if (!this.config.get('MQTT_ENABLED', { infer: true })) {
      this.logger.log('MQTT disabled by configuration');
      return;
    }

    const settings = Object.assign(new Environment(), {
      MQTT_CLIENT_ID: this.config.get('MQTT_CLIENT_ID', { infer: true }),
      MQTT_CA_PATH: this.config.get('MQTT_CA_PATH', { infer: true }),
      MQTT_CERT_PATH: this.config.get('MQTT_CERT_PATH', { infer: true }),
      MQTT_KEY_PATH: this.config.get('MQTT_KEY_PATH', { infer: true }),
      MQTT_USERNAME: this.config.get('MQTT_USERNAME', { infer: true }),
      MQTT_PASSWORD: this.config.get('MQTT_PASSWORD', { infer: true }),
    });

    this.client = connect(this.config.get('MQTT_URL', { infer: true }), createMqttOptions(settings));
    this.client.on('connect', () => this.logger.log('MQTT 5 connected over TLS'));
    this.client.on('error', () => this.logger.error('MQTT connection failed; check broker, TLS and credentials'));
    this.client.on('offline', () => this.logger.warn('MQTT offline; reconnecting'));
    // Subscriptions and command publishing will be added by their user stories.
  }

  getConnectionStatus(): MqttStatus {
    if (!this.config.get('MQTT_ENABLED', { infer: true })) return 'disabled';
    return this.client?.connected ? 'up' : 'down';
  }

  async onModuleDestroy(): Promise<void> {
    await this.client?.endAsync(true);
  }
}
