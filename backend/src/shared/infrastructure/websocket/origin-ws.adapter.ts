import type { INestApplicationContext } from '@nestjs/common';
import { WsAdapter } from '@nestjs/platform-ws';
import { WebSocketServer, type ServerOptions } from 'ws';

export class OriginWsAdapter extends WsAdapter {
  private readonly allowedOrigins: Set<string>;

  constructor(app: INestApplicationContext, origins: string[]) {
    super(app);
    this.allowedOrigins = new Set(origins);
  }

  override create(port: number, options?: ServerOptions): WebSocketServer {
    return super.create(port, {
      ...options,
      // Native Android clients may omit Origin. This is not authentication.
      verifyClient: ({ origin }: { origin: string }) => !origin || this.allowedOrigins.has(origin),
    }) as WebSocketServer;
  }
}
