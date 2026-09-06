import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Environment } from '../../../../config/environment';
import { MarkStaleNodesInactiveUseCase } from '../../application/mark-stale-nodes-inactive.use-case';

@Injectable()
export class HeartbeatTimeoutScheduler implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(HeartbeatTimeoutScheduler.name);
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly markStaleNodes: MarkStaleNodesInactiveUseCase,
    private readonly config: ConfigService<Environment, true>,
  ) {}

  onModuleInit(): void {
    const intervalMs = this.config.get('NODE_HEARTBEAT_CHECK_INTERVAL_MS', { infer: true });
    this.timer = setInterval(() => {
      void this.tick();
    }, intervalMs);

    if (typeof this.timer.unref === 'function') {
      this.timer.unref();
    }
  }

  async tick(): Promise<void> {
    try {
      const transitioned = await this.markStaleNodes.execute();
      if (transitioned.length > 0) {
        this.logger.log(`Heartbeat timeout check marked ${transitioned.length} stale node(s) as INACTIVE`);
      }
    } catch (error: unknown) {
      this.logger.error('Failed to run heartbeat timeout check', error instanceof Error ? error.stack : String(error));
    }
  }

  onModuleDestroy(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
  }
}
