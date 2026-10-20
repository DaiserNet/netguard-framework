import { NODE_ID_PATTERN, REGISTRATION_LABEL_PATTERN } from '../../../modules/nodes/domain/node-registration';
import { Logger } from '@nestjs/common';
import { ConnectedSocket, MessageBody, SubscribeMessage, WebSocketGateway, type OnGatewayConnection, type OnGatewayDisconnect } from '@nestjs/websockets';
import { WebSocket } from 'ws';
import type { RealtimeEvent, RealtimeEventPublisherPort } from '../../application/ports/realtime-event-publisher.port';

function room(input: unknown): string | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const keys = Object.keys(input);
  if (keys.length !== 1 || (keys[0] !== 'auditId' && keys[0] !== 'nodeId')) return null;
  const key = keys[0];
  const value: unknown = (input as Record<string, unknown>)[key];
  const limit = key === 'nodeId' ? 50 : 100;
  return typeof value === 'string' && value.length <= limit && (key === 'nodeId' ? NODE_ID_PATTERN : REGISTRATION_LABEL_PATTERN).test(value)
    ? key + ':' + value : null;
}

@WebSocketGateway({ path: '/ws', maxPayload: 65536 })
export class RealtimeGateway implements OnGatewayConnection<WebSocket>, OnGatewayDisconnect<WebSocket>, RealtimeEventPublisherPort {
  private readonly logger = new Logger(RealtimeGateway.name);
  private readonly subscriptions = new Map<WebSocket, Set<string>>();

  handleConnection(client: WebSocket): void {
    this.subscriptions.set(client, new Set());
    this.send(client, { event: 'system.ready', data: { service: 'netguard-api' } });
  }

  handleDisconnect(client: WebSocket): void { this.subscriptions.delete(client); }

  @SubscribeMessage('realtime.subscribe')
  subscribe(@ConnectedSocket() client: WebSocket, @MessageBody() input: unknown): void {
    const key = room(input);
    const rooms = this.subscriptions.get(client);
    if (!key || !rooms || (!rooms.has(key) && rooms.size >= 100)) {
      this.send(client, { event: 'realtime.error', data: { code: 'INVALID_SUBSCRIPTION' } });
      return;
    }
    rooms.add(key);
    this.send(client, { event: 'realtime.subscribed', data: input });
  }

  @SubscribeMessage('realtime.unsubscribe')
  unsubscribe(@ConnectedSocket() client: WebSocket, @MessageBody() input: unknown): void {
    const key = room(input);
    if (!key) {
      this.send(client, { event: 'realtime.error', data: { code: 'INVALID_SUBSCRIPTION' } });
      return;
    }
    this.subscriptions.get(client)?.delete(key);
    this.send(client, { event: 'realtime.unsubscribed', data: input });
  }

  publish(event: RealtimeEvent): void {
    for (const [client, rooms] of this.subscriptions) {
      if ((event.auditId !== null && rooms.has('auditId:' + event.auditId)) || rooms.has('nodeId:' + event.nodeId)) {
        this.send(client, { event: event.eventType, data: event });
      }
    }
  }

  private send(client: WebSocket, message: object): void {
    if (client.readyState !== WebSocket.OPEN) return;
    // Drop slow clients; realtime has no replay or durable delivery guarantee.
    if (client.bufferedAmount > 1024 * 1024) {
      this.subscriptions.delete(client);
      client.terminate();
      return;
    }
    try {
      client.send(JSON.stringify(message), error => {
        if (error) this.logger.warn('Realtime socket delivery failed');
      });
    } catch { this.logger.warn('Realtime socket delivery failed'); }
  }
}
