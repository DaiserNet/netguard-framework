import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { HealthReport, HealthService } from './health.service';

/**
 * Controlador de Salud del Sistema (HU-002 / NE-15).
 * Expone la ruta pública GET /api/v1/health.
 */
@Controller('health')
export class HealthController {
  constructor(private readonly healthService: HealthService) {}

  @Get()
  async getHealth(): Promise<HealthReport> {
    const report = await this.healthService.checkHealth();

    // Cumplimiento del criterio de aceptación NE-15:
    // Si PostgreSQL está UP responde HTTP 200, si está DOWN responde HTTP 503 Service Unavailable
    if (report.status !== 'ok') {
      throw new ServiceUnavailableException(report);
    }

    return report;
  }
}
