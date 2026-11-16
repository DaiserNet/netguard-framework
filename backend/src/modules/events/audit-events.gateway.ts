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

export interface NodeStatusChangedNotification {
  nodeId: string;
  status: string;
  previousStatus?: string;
  nodeType?: string;
  capabilities?: string[];
  ip?: string;
  lastActivityAt?: string | Date;
  errorReason?: string | null;
  metrics?: Record<string, unknown>;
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

    if (
      data &&
      typeof data === 'object' &&
      'nodeId' in data &&
      typeof (data as { nodeId?: unknown }).nodeId === 'string' &&
      'status' in data &&
      typeof (data as { status?: unknown }).status === 'string'
    ) {
      this.emitNodeStatusChanged(data as NodeStatusChangedNotification);
    }
  }

  emitNodeStatusChanged(data: NodeStatusChangedNotification): void {
    const occurredAt =
      data.lastActivityAt instanceof Date
        ? data.lastActivityAt.toISOString()
        : typeof data.lastActivityAt === 'string' && data.lastActivityAt
          ? data.lastActivityAt
          : new Date().toISOString();

    this.broadcast('node.status.changed', {
      eventType: 'node.status.changed',
      version: 1,
      occurredAt,
      nodeId: data.nodeId,
      status: data.status,
      previousStatus: data.previousStatus ?? data.status,
      nodeType: data.nodeType,
      capabilities: data.capabilities,
      lastActivityAt: occurredAt,
      ip: data.ip,
      errorReason: data.errorReason ?? null,
      metrics: data.metrics,
      auditId: null,
      executionId: null,
      testCaseId: null,
      payload: {
        previousStatus: data.previousStatus ?? data.status,
        status: data.status,
        nodeType: data.nodeType,
        capabilities: data.capabilities,
        lastActivityAt: occurredAt,
        errorReason: data.errorReason ?? null,
      },
    });
  }

  emitTelemetryReceived(data: unknown): void {
    this.broadcast('telemetry:received', data);
  }

  @SubscribeMessage('ping')
  handlePing(): { event: string; timestamp: string } {
    return {
      event: 'pong',
      timestamp: new Date().toISOString(),
    };
  }
}
