import { ServiceUnavailableException } from '@nestjs/common';
import { CheckHealthUseCase } from '../../src/modules/health/application/check-health.use-case';
import type { MqttHealthPort } from '../../src/modules/health/application/ports/mqtt-health.port';
import type { PostgresHealthPort } from '../../src/modules/health/application/ports/postgres-health.port';
import { HealthController } from '../../src/shared/infrastructure/http/health.controller';

describe('HealthController', () => {
  const postgres: jest.Mocked<PostgresHealthPort> = { check: jest.fn() };
  const mqtt: jest.Mocked<MqttHealthPort> = { getConnectionStatus: jest.fn() };
  const controller = new HealthController(new CheckHealthUseCase(postgres, mqtt));

  it('exposes the application report when the required services are available', async () => {
    postgres.check.mockResolvedValue('up');
    mqtt.getConnectionStatus.mockReturnValue('up');
    await expect(controller.readiness()).resolves.toEqual({
      status: 'ok',
      services: { backend: 'up', postgres: 'up', mqtt: 'up' },
    });
  });

  it('maps an unavailable dependency to HTTP 503 and keeps the health response body', async () => {
    postgres.check.mockResolvedValue('down');
    mqtt.getConnectionStatus.mockReturnValue('up');
    try {
      await controller.readiness();
      throw new Error('Expected readiness to fail');
    } catch (error) {
      expect(error).toBeInstanceOf(ServiceUnavailableException);
      const exception = error as ServiceUnavailableException;
      expect(exception.getStatus()).toBe(503);
      expect(exception.getResponse()).toEqual({
        status: 'error',
        services: { backend: 'up', postgres: 'down', mqtt: 'up' },
      });
    }
  });

  it('keeps process liveness independent of the unavailable dependencies', () => {
    expect(controller.live()).toEqual({ status: 'ok' });
    expect(postgres.check.mock.calls).toHaveLength(0);
    expect(mqtt.getConnectionStatus.mock.calls).toHaveLength(0);
  });
});
