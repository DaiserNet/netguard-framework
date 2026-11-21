import { signal } from '@angular/core';
import { AuthFacade } from '../auth/facades/auth.facade';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { API_CONFIG } from '../api/api.config';
import { WebSocketService } from './websocket.service';

class MockWebSocket {
  static instances: MockWebSocket[] = [];
  readyState: number = WebSocket.CONNECTING;
  onopen: (() => void) | null = null;
  onmessage: ((event: MessageEvent<string>) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  send = vi.fn();
  close = vi.fn().mockImplementation(() => {
    this.readyState = WebSocket.CLOSED;
    this.onclose?.();
  });

  constructor(public url: string) {
    MockWebSocket.instances.push(this);
  }

  simulateOpen(): void {
    this.readyState = WebSocket.OPEN;
    this.onopen?.();
  }

  simulateMessage(data: unknown): void {
    this.onmessage?.({ data: JSON.stringify(data) } as MessageEvent<string>);
  }
}

describe('WebSocketService', () => {
  let service: WebSocketService;
  let originalWebSocket: typeof WebSocket;

  beforeEach(() => {
    MockWebSocket.instances = [];
    originalWebSocket = globalThis.WebSocket;
    globalThis.WebSocket = MockWebSocket as unknown as typeof WebSocket;

    TestBed.configureTestingModule({
      providers: [
        WebSocketService,
        { provide: AuthFacade, useValue: { isDemo: signal(false), isAuthenticated: signal(true) } },
        {
          provide: API_CONFIG,
          useValue: {
            restBaseUrl: 'http://localhost:3000',
            wsUrl: 'ws://localhost:3000/ws',
          },
        },
      ],
    });

    service = TestBed.inject(WebSocketService);
  });

  afterEach(() => {
    service.ngOnDestroy();
    globalThis.WebSocket = originalWebSocket;
  });

  it('should create and initialize connection', () => {
    expect(service).toBeTruthy();
    expect(MockWebSocket.instances.length).toBe(1);
    expect(MockWebSocket.instances[0].url).toBe('ws://localhost:3000/ws');
  });

  it('should update isConnected signal when socket opens and closes', () => {
    const socket = MockWebSocket.instances[0];
    expect(service.isConnected()).toBe(false);

    socket.simulateOpen();
    expect(service.isConnected()).toBe(true);

    socket.close();
    expect(service.isConnected()).toBe(false);
  });

  it('should emit events filtered by event type', () => {
    const socket = MockWebSocket.instances[0];
    socket.simulateOpen();

    let receivedData: unknown = null;
    service.onEvent('test.event').subscribe((data) => {
      receivedData = data;
    });

    socket.simulateMessage({ event: 'other.event', data: { value: 123 } });
    expect(receivedData).toBeNull();

    socket.simulateMessage({ event: 'test.event', data: { value: 456 } });
    expect(receivedData).toEqual({ value: 456 });
  });

  it('should send subscription message when subscribing to a node', () => {
    const socket = MockWebSocket.instances[0];
    socket.simulateOpen();

    service.subscribeToNode('esp32-01');

    expect(socket.send).toHaveBeenCalledWith(
      JSON.stringify({ event: 'realtime.subscribe', data: { nodeId: 'esp32-01' } })
    );
  });

  it('should send unsubscribe message when unsubscribing from a node', () => {
    const socket = MockWebSocket.instances[0];
    socket.simulateOpen();

    service.subscribeToNode('esp32-01');
    service.unsubscribeFromNode('esp32-01');

    expect(socket.send).toHaveBeenCalledWith(
      JSON.stringify({ event: 'realtime.unsubscribe', data: { nodeId: 'esp32-01' } })
    );
  });
});
