import { HealthService } from '../../src/modules/health/health.service';
import type { PrismaService } from '../../src/shared/infrastructure/persistence/prisma.service';
import type { MqttService } from '../../src/shared/infrastructure/mqtt/mqtt.service';

describe('HealthService (HU-002 / NE-15 y HU-004 / NE-42)', () => {
  let service: HealthService;
  let mockPrisma: Partial<PrismaService>;
  let mockMqtt: Partial<MqttService>;

  beforeEach(() => {
    mockPrisma = {
      $queryRaw: jest.fn(),
    };
    mockMqtt = {
      getConnectionStatus: jest.fn().mockReturnValue('up'),
    };
    service = new HealthService(mockPrisma as PrismaService, mockMqtt as MqttService);
  });

  it('debe responder status ok con database up y mqtt up cuando ambos responden', async () => {
    (mockPrisma.$queryRaw as jest.Mock).mockResolvedValueOnce([{ '?column?': 1 }]);

    const report = await service.checkHealth();

    expect(report.status).toBe('ok');
    expect(report.services.backend).toBe('up');
    expect(report.services.database).toBe('up');
    expect(report.services.mqtt).toBe('up');
    expect(report.uptimeSeconds).toBeGreaterThanOrEqual(0);
  });

  it('debe responder status degraded y database down cuando PostgreSQL falla', async () => {
    (mockPrisma.$queryRaw as jest.Mock).mockRejectedValueOnce(new Error('Conexión rechazada'));

    const report = await service.checkHealth();

    expect(report.status).toBe('degraded');
    expect(report.services.backend).toBe('up');
    expect(report.services.database).toBe('down');
  });

  it('debe responder status degraded si MQTT está en estado down', async () => {
    (mockPrisma.$queryRaw as jest.Mock).mockResolvedValueOnce([{ '?column?': 1 }]);
    (mockMqtt.getConnectionStatus as jest.Mock).mockReturnValue('down');

    const report = await service.checkHealth();

    expect(report.status).toBe('degraded');
    expect(report.services.database).toBe('up');
    expect(report.services.mqtt).toBe('down');
  });

  it('debe responder status ok si MQTT está disabled para desarrollo local', async () => {
    (mockPrisma.$queryRaw as jest.Mock).mockResolvedValueOnce([{ '?column?': 1 }]);
    (mockMqtt.getConnectionStatus as jest.Mock).mockReturnValue('disabled');

    const report = await service.checkHealth();

    expect(report.status).toBe('ok');
    expect(report.services.database).toBe('up');
    expect(report.services.mqtt).toBe('disabled');
  });
});
