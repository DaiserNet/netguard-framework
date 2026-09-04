import { WebSocketGateway, type OnGatewayConnection } from '@nestjs/websockets';
import type { WebSocket } from 'ws';

@WebSocketGateway({ path: '/ws', maxPayload: 65536 })
export class RealtimeGateway implements OnGatewayConnection<WebSocket> {
  handleConnection(client: WebSocket): void {
    client.send(JSON.stringify({ event: 'system.ready', data: { service: 'netguard-api' } }));
  }
}
