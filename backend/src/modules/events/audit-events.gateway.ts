import { Injectable, Logger } from '@nestjs/common';
import {
  WebSocketGateway,
  WebSocketServer,
  type OnGatewayInit,
  type OnGatewayConnection,
  type OnGatewayDisconnect,
  SubscribeMessage,
} from '@nestjs/websockets';
import { Server, WebSocket } from 'ws';

export interface WebSocketEventMessage<T = unknown> {
  event: string;
  data: T;
  timestamp: string;
}

@Injectable()
@WebSocketGateway({ path: '/ws' })
export class AuditEventsGateway
  implements OnGatewayInit<Server>, OnGatewayConnection<WebSocket>, OnGatewayDisconnect<WebSocket>
{
  @WebSocketServer()
  server?: Server;

  private readonly logger = new Logger(AuditEventsGateway.name);

  afterInit(server: Server): void {
    this.server = server;
    this.logger.log('Canal WebSocket de telemetría y auditoría en tiempo real inicializado en /ws');
  }

  handleConnection(client: WebSocket, ..._args: unknown[]): void {
    void client; void _args;
    this.logger.log('Cliente WebSocket conectado al feed en tiempo real de NetGuard');
  }

  handleDisconnect(client: WebSocket): void {
    void client;
    this.logger.log('Cliente WebSocket desconectado');
  }

  broadcast<T = unknown>(event: string, data: T): void {
    if (!this.server?.clients) return;

    const payload: WebSocketEventMessage<T> = {
      event,
      data,
      timestamp: new Date().toISOString(),
    };

    const serialized = JSON.stringify(payload);

    for (const client of this.server.clients) {
      if (client.readyState === 1 /* WebSocket.OPEN */) {
        try {
          client.send(serialized);
        } catch (error) {
          this.logger.warn(`Error al emitir evento '${event}' a cliente WebSocket: ${(error as Error).message}`);
        }
      }
    }
  }

  emitExecutionDispatched(data: unknown): void {
    this.broadcast('execution:dispatched', data);
  }

  emitExecutionCompleted(data: unknown): void {
    this.broadcast('execution:completed', data);
  }

  emitNodeStatus(data: unknown): void {
    this.broadcast('node:status', data);
  }

  emitTelemetryReceived(data: unknown): void {
    this.broadcast('telemetry:received', data);
  }

  emitExecutionStatusChanged(data: unknown): void {
    this.broadcast('execution.status.changed', data);
  }

  emitEvidenceStored(data: unknown): void {
    this.broadcast('evidence.stored', data);
  }

  emitAuditEvaluated(data: unknown): void {
    this.broadcast('audit.evaluated', data);
  }

  emitNodeStatusChanged(data: unknown): void {
    this.broadcast('node.status.changed', data);
  }

  @SubscribeMessage('realtime.subscribe')
  handleSubscribe(): { event: string; timestamp: string } {
    return {
      event: 'realtime.subscribed',
      timestamp: new Date().toISOString(),
    };
  }

  @SubscribeMessage('realtime.unsubscribe')
  handleUnsubscribe(): { event: string; timestamp: string } {
    return {
      event: 'realtime.unsubscribed',
      timestamp: new Date().toISOString(),
    };
  }

  @SubscribeMessage('ping')
  handlePing(): { event: string; timestamp: string } {
    return {
      event: 'pong',
      timestamp: new Date().toISOString(),
    };
  }
}
