import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { NodesService } from './nodes.service';

/**
 * Watchdog en segundo plano para monitoreo de disponibilidad multi-sonda (BE-03 / NE-74).
 * Ejecuta un barrido cada 5 segundos y transiciona automaticamente a INACTIVE
 * cualquier sonda (ESP32 u ORANGE_PI) cuyo lastActivityAt supere el umbral de 15 segundos (>15s).
 */
@Injectable()
export class NodesScheduler {
  private readonly logger = new Logger(NodesScheduler.name);

  constructor(private readonly nodesService: NodesService) {}

  @Cron(CronExpression.EVERY_5_SECONDS)
  async handleWatchdogTick(): Promise<number> {
    try {
      return await this.nodesService.checkInactiveNodes();
    } catch (error) {
      this.logger.error(
        `Error durante la evaluacion periodica del watchdog de disponibilidad: ${(error as Error).message}`,
      );
      return 0;
    }
  }
}
