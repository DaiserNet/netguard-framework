import { RealtimeModule } from '../../shared/infrastructure/websocket/realtime.module';
import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Environment } from '../../config/environment';
import { PrismaModule } from '../../shared/infrastructure/persistence/prisma.module';
import { MqttModule } from '../../shared/infrastructure/mqtt/mqtt.module';
import { NODE_REPOSITORY, type NodeRepository } from './application/ports/node.repository';
import {
  NODE_ACTIVITY_REPOSITORY,
  type NodeActivityRepository,
} from './application/ports/node-activity.repository';
import { CLOCK_PORT, type ClockPort } from './application/ports/clock.port';
import {
  NODE_STATUS_EVENT_PUBLISHER,
  type NodeStatusEventPublisherPort,
} from './application/ports/node-status-event-publisher.port';
import {
  NODE_HEARTBEAT_SUBSCRIBER,
  type NodeHeartbeatSubscriberPort,
} from './application/ports/node-heartbeat-subscriber.port';
import { RegisterNodeUseCase } from './application/register-node.use-case';
import { HandleNodeHeartbeatUseCase } from './application/handle-node-heartbeat.use-case';
import { MarkStaleNodesInactiveUseCase } from './application/mark-stale-nodes-inactive.use-case';
import { MarkNodeExecutingUseCase } from './application/mark-node-executing.use-case';
import { MarkNodeActiveUseCase } from './application/mark-node-active.use-case';
import { ReportNodeErrorUseCase } from './application/report-node-error.use-case';
import { NodesController } from './infrastructure/http/nodes.controller';
import { PrismaNodeRepository } from './infrastructure/persistence/prisma-node.repository';
import { SystemClock } from './infrastructure/clock/system-clock';
import { LoggingNodeStatusEventPublisher } from './infrastructure/events/logging-node-status-event-publisher';
import { NodeHeartbeatMqttConsumer } from './infrastructure/mqtt/node-heartbeat-mqtt.consumer';
import { HeartbeatTimeoutScheduler } from './infrastructure/scheduling/heartbeat-timeout.scheduler';

@Module({
  imports: [PrismaModule, MqttModule, RealtimeModule],
  controllers: [NodesController],
  providers: [
    PrismaNodeRepository,
    { provide: NODE_REPOSITORY, useExisting: PrismaNodeRepository },
    { provide: NODE_ACTIVITY_REPOSITORY, useExisting: PrismaNodeRepository },
    { provide: CLOCK_PORT, useClass: SystemClock },
    { provide: NODE_STATUS_EVENT_PUBLISHER, useClass: LoggingNodeStatusEventPublisher },
    NodeHeartbeatMqttConsumer,
    { provide: NODE_HEARTBEAT_SUBSCRIBER, useExisting: NodeHeartbeatMqttConsumer },
    HeartbeatTimeoutScheduler,
    {
      provide: RegisterNodeUseCase,
      useFactory: (nodes: NodeRepository, subscriber: NodeHeartbeatSubscriberPort) =>
        new RegisterNodeUseCase(nodes, subscriber),
      inject: [NODE_REPOSITORY, NODE_HEARTBEAT_SUBSCRIBER],
    },
    {
      provide: HandleNodeHeartbeatUseCase,
      useFactory: (nodes: NodeActivityRepository, clock: ClockPort, publisher: NodeStatusEventPublisherPort) =>
        new HandleNodeHeartbeatUseCase(nodes, clock, publisher),
      inject: [NODE_ACTIVITY_REPOSITORY, CLOCK_PORT, NODE_STATUS_EVENT_PUBLISHER],
    },
    {
      provide: MarkStaleNodesInactiveUseCase,
      useFactory: (
        nodes: NodeActivityRepository,
        clock: ClockPort,
        config: ConfigService<Environment, true>,
        publisher: NodeStatusEventPublisherPort,
      ) => {
        const timeoutMs = config.get('NODE_HEARTBEAT_TIMEOUT_MS', { infer: true });
        return new MarkStaleNodesInactiveUseCase(nodes, clock, timeoutMs, publisher);
      },
      inject: [NODE_ACTIVITY_REPOSITORY, CLOCK_PORT, ConfigService, NODE_STATUS_EVENT_PUBLISHER],
    },
    {
      provide: MarkNodeExecutingUseCase,
      useFactory: (nodes: NodeActivityRepository, publisher: NodeStatusEventPublisherPort) =>
        new MarkNodeExecutingUseCase(nodes, publisher),
      inject: [NODE_ACTIVITY_REPOSITORY, NODE_STATUS_EVENT_PUBLISHER],
    },
    {
      provide: MarkNodeActiveUseCase,
      useFactory: (nodes: NodeActivityRepository, publisher: NodeStatusEventPublisherPort) =>
        new MarkNodeActiveUseCase(nodes, publisher),
      inject: [NODE_ACTIVITY_REPOSITORY, NODE_STATUS_EVENT_PUBLISHER],
    },
    {
      provide: ReportNodeErrorUseCase,
      useFactory: (nodes: NodeActivityRepository, publisher: NodeStatusEventPublisherPort) =>
        new ReportNodeErrorUseCase(nodes, publisher),
      inject: [NODE_ACTIVITY_REPOSITORY, NODE_STATUS_EVENT_PUBLISHER],
    },
  ],
  exports: [
    NODE_REPOSITORY,
    NODE_ACTIVITY_REPOSITORY,
    CLOCK_PORT,
    NODE_STATUS_EVENT_PUBLISHER,
    RegisterNodeUseCase,
    HandleNodeHeartbeatUseCase,
    MarkStaleNodesInactiveUseCase,
    MarkNodeExecutingUseCase,
    MarkNodeActiveUseCase,
    ReportNodeErrorUseCase,
  ],
})
export class NodesModule {}
