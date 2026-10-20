import { Inject } from '@nestjs/common';
import { REALTIME_EVENT_PUBLISHER, publishRealtime, type RealtimeEventPublisherPort } from '../../../../shared/application/ports/realtime-event-publisher.port';
import { Injectable, Logger } from '@nestjs/common';
import type {
  NodeStatusChangedEvent,
  NodeStatusEventPublisherPort,
} from '../../application/ports/node-status-event-publisher.port';

@Injectable()
export class LoggingNodeStatusEventPublisher implements NodeStatusEventPublisherPort {
  private readonly logger = new Logger(LoggingNodeStatusEventPublisher.name);

  constructor(@Inject(REALTIME_EVENT_PUBLISHER) private readonly realtime: RealtimeEventPublisherPort) {}

  async publishStatusChanged(event: NodeStatusChangedEvent): Promise<void> {
    this.logger.log(
      `Node status changed: nodeId=${event.nodeId} previous=${event.previousStatus} current=${event.status} lastActivity=${event.lastActivityAt.toISOString()}`,
    );
    await publishRealtime(this.realtime, { version: 1, eventType: 'node.status.changed',
      occurredAt: new Date().toISOString(), nodeId: event.nodeId,
      auditId: null, executionId: null, testCaseId: null,
      payload: { previousStatus: event.previousStatus, status: event.status } });
  }
}
