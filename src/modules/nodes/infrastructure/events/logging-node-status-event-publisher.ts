import { Injectable, Logger } from '@nestjs/common';
import type {
  NodeStatusChangedEvent,
  NodeStatusEventPublisherPort,
} from '../../application/ports/node-status-event-publisher.port';

@Injectable()
export class LoggingNodeStatusEventPublisher implements NodeStatusEventPublisherPort {
  private readonly logger = new Logger(LoggingNodeStatusEventPublisher.name);

  publishStatusChanged(event: NodeStatusChangedEvent): void {
    this.logger.log(
      `Node status changed: nodeId=${event.nodeId} previous=${event.previousStatus} current=${event.status} lastActivity=${event.lastActivityAt.toISOString()}`,
    );
  }
}
