import { Controller, Get, Header, ServiceUnavailableException } from '@nestjs/common';
import { CheckHealthUseCase, type HealthReport } from '../../../modules/health/application/check-health.use-case';
import { Public } from '../../../modules/auth/infrastructure/decorators/public.decorator';

@Public()
@Controller('health')
export class HealthController {
  constructor(private readonly checkHealth: CheckHealthUseCase) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  async readiness(): Promise<HealthReport> {
    const report = await this.checkHealth.execute();
    if (report.status === 'error') throw new ServiceUnavailableException(report);
    return report;
  }

  /** Process liveness only; does not assert PostgreSQL or MQTT readiness. */
  @Get('live')
  @Header('Cache-Control', 'no-store')
  live(): { status: string } {
    return { status: 'ok' };
  }
}
