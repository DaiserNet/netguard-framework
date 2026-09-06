import { Module } from '@nestjs/common';
import { REALTIME_EVENT_PUBLISHER } from '../../application/ports/realtime-event-publisher.port';
import { RealtimeGateway } from './realtime.gateway';

@Module({ providers: [RealtimeGateway, { provide: REALTIME_EVENT_PUBLISHER, useExisting: RealtimeGateway }],
  exports: [REALTIME_EVENT_PUBLISHER] })
export class RealtimeModule {}
