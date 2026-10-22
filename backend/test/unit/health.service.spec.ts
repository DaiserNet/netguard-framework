import { HealthService } from '../../src/modules/health/health.service';
import type { PrismaService } from '../../src/shared/infrastructure/persistence/prisma.service';

describe('HealthService (HU-002 / NE-15)', () => {
  let service: HealthService;
  let mockPrisma: Partial<PrismaService>;

  beforeEach(() => {
    mockPrisma = {
      $queryRaw: jest.fn(),
    };
    service = new HealthService(mockPrisma as PrismaService);
  });

  it('debe responder status ok y database up cuando PostgreSQL responde', async () => {
    (mockPrisma.$queryRaw as jest.Mock).mockResolvedValueOnce([{ '?column?': 1 }]);

    const report = await service.checkHealth();

    expect(report.status).toBe('ok');
    expect(report.services.backend).toBe('up');
    expect(report.services.database).toBe('up');
    expect(report.uptimeSeconds).toBeGreaterThanOrEqual(0);
  });

  it('debe responder status degraded y database down cuando PostgreSQL falla', async () => {
    (mockPrisma.$queryRaw as jest.Mock).mockRejectedValueOnce(new Error('Conexión rechazada'));

    const report = await service.checkHealth();

    expect(report.status).toBe('degraded');
    expect(report.services.backend).toBe('up');
    expect(report.services.database).toBe('down');
  });
});
