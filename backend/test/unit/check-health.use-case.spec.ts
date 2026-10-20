import { CheckHealthUseCase, type HealthReport } from '../../src/modules/health/application/check-health.use-case';
import type { MqttHealthPort, MqttStatus } from '../../src/modules/health/application/ports/mqtt-health.port';
import type { PostgresHealthPort, PostgresStatus } from '../../src/modules/health/application/ports/postgres-health.port';

describe('CheckHealthUseCase', () => {
  const postgres: jest.Mocked<PostgresHealthPort> = { check: jest.fn() };
  const mqtt: jest.Mocked<MqttHealthPort> = { getConnectionStatus: jest.fn() };
  const useCase = new CheckHealthUseCase(postgres, mqtt);

  it.each<[PostgresStatus, MqttStatus, HealthReport['status']]>([
    ['up', 'up', 'ok'],
    ['up', 'down', 'error'],
    ['up', 'disabled', 'ok'],
    ['down', 'up', 'error'],
    ['down', 'down', 'error'],
    ['down', 'disabled', 'error'],
  ])('reports PostgreSQL=%s and MQTT=%s as %s', async (databaseStatus, mqttStatus, status) => {
    postgres.check.mockResolvedValue(databaseStatus);
    mqtt.getConnectionStatus.mockReturnValue(mqttStatus);

    await expect(useCase.execute()).resolves.toEqual({
      status,
      services: { backend: 'up', postgres: databaseStatus, mqtt: mqttStatus },
    });
    expect(postgres.check.mock.calls).toHaveLength(1);
    expect(mqtt.getConnectionStatus.mock.calls).toHaveLength(1);
  });

  it('checks dependencies again after a failure, allowing recovery without restarting the backend', async () => {
    postgres.check.mockResolvedValueOnce('down').mockResolvedValueOnce('up');
    mqtt.getConnectionStatus.mockReturnValue('up');

    expect((await useCase.execute()).status).toBe('error');
    expect((await useCase.execute()).status).toBe('ok');
    expect(postgres.check.mock.calls).toHaveLength(2);
  });
});
