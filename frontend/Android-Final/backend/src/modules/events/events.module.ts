import { Global, Module } from '@nestjs/common';
import { AuditEventsGateway } from './audit-events.gateway';

@Global()
@Module({
  providers: [AuditEventsGateway],
  exports: [AuditEventsGateway],
})
export class EventsModule {}
