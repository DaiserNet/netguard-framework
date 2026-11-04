import { effect, inject, Injectable, OnDestroy, signal } from '@angular/core';
import { filter, map, Observable, Subject } from 'rxjs';
import { AuthFacade } from '../auth/facades/auth.facade';
import { API_CONFIG } from '../api/api.config';

export interface WebSocketMessage<T = unknown> {
  event: string;
  data: T;
}

@Injectable({
  providedIn: 'root',
})
export class WebSocketService implements OnDestroy {
  private readonly config = inject(API_CONFIG);
  private socket: WebSocket | null = null;
  private readonly message$ = new Subject<WebSocketMessage>();
  private readonly activeSubscriptions = new Set<string>();
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private shouldReconnect = true;

  readonly isConnected = signal(false);

  private readonly auth = inject(AuthFacade);
  constructor() {
    this.connect();
    effect(() => {
      if (this.auth.isDemo()) {
        this.shouldReconnect = false;
        if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
        this.reconnectTimer = null;
        this.socket?.close();
        this.isConnected.set(false);
      } else { this.shouldReconnect = true; this.connect(); }
    });
  }

  connect(): void {
    if (this.auth.isDemo()) return;
    if (this.socket && (this.socket.readyState === WebSocket.OPEN || this.socket.readyState === WebSocket.CONNECTING)) {
      return;
    }

    try {
      this.socket = new WebSocket(this.config.wsUrl);

      this.socket.onopen = () => {
        this.isConnected.set(true);
        this.resubscribe();
      };

      this.socket.onmessage = (event: MessageEvent<string>) => {
        try {
          const parsed = JSON.parse(event.data) as WebSocketMessage;
          this.message$.next(parsed);
        } catch {
          // Ignore malformed message frames
        }
      };

      this.socket.onclose = () => {
        this.isConnected.set(false);
        this.socket = null;
        if (this.shouldReconnect) {
          this.scheduleReconnect();
        }
      };

      this.socket.onerror = () => {
        this.socket?.close();
      };
    } catch {
      this.isConnected.set(false);
      if (this.shouldReconnect) {
        this.scheduleReconnect();
      }
    }
  }

  onEvent<T>(eventType: string): Observable<T> {
    return this.message$.asObservable().pipe(
      filter((msg) => msg.event === eventType),
      map((msg) => msg.data as T),
    );
  }

  subscribeToNode(nodeId: string): void {
    const key = `nodeId:${nodeId}`;
    this.activeSubscriptions.add(key);
    this.send({ event: 'realtime.subscribe', data: { nodeId } });
  }

  unsubscribeFromNode(nodeId: string): void {
    const key = `nodeId:${nodeId}`;
    this.activeSubscriptions.delete(key);
    this.send({ event: 'realtime.unsubscribe', data: { nodeId } });
  }

  send(message: WebSocketMessage): void {
    if (this.socket && this.socket.readyState === WebSocket.OPEN) {
      this.socket.send(JSON.stringify(message));
    }
  }

  private resubscribe(): void {
    for (const sub of this.activeSubscriptions) {
      const [type, value] = sub.split(':');
      if (type === 'nodeId') {
        this.send({ event: 'realtime.subscribe', data: { nodeId: value } });
      }
    }
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer) {
      return;
    }
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, 3000);
  }

  ngOnDestroy(): void {
    this.shouldReconnect = false;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
    }
    if (this.socket) {
      this.socket.close();
      this.socket = null;
    }
    this.message$.complete();
  }
}
