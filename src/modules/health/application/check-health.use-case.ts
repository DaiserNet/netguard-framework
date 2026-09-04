import type { MqttHealthPort, MqttStatus } from './ports/mqtt-health.port';
import type { PostgresHealthPort, PostgresStatus } from './ports/postgres-health.port';

export interface HealthReport {
  readonly status: 'ok' | 'error';
  readonly services: {
    readonly backend: 'up';
    readonly postgres: PostgresStatus;
    readonly mqtt: MqttStatus;
  };
}

export class CheckHealthUseCase {
  constructor(
    private readonly postgres: PostgresHealthPort,
    private readonly mqtt: MqttHealthPort,
  ) {}

  async execute(): Promise<HealthReport> {
    const postgres = await this.postgres.check();
    const mqtt = this.mqtt.getConnectionStatus();

    return {
      status: postgres === 'up' && mqtt !== 'down' ? 'ok' : 'error',
      services: { backend: 'up', postgres, mqtt },
    };
  }
}
