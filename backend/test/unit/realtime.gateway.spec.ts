import { WebSocket } from 'ws';
import { Logger } from '@nestjs/common';
import { RealtimeGateway } from '../../src/shared/infrastructure/websocket/realtime.gateway';
import type { RealtimeEvent } from '../../src/shared/application/ports/realtime-event-publisher.port';

describe('RealtimeGateway', () => {
  const event: RealtimeEvent = { version: 1, eventType: 'audit.evaluated', occurredAt: '2026-09-06T12:00:00.000Z',
    auditId: 'AUD-001', nodeId: 'ESP32-01', executionId: 'execution', testCaseId: 'case',
    payload: { sourceNodeId: 'ESP32-01', targetId: 'TARGET-01', expectedResult: null,
      observedResult: null, evaluation: 'ERROR', status: 'ERROR' } };
  function socket() {
    const mock = { readyState: WebSocket.OPEN as number, bufferedAmount: 0, send: jest.fn(), terminate: jest.fn() };
    return { mock, client: mock as unknown as WebSocket };
  }
  it('isolates subscriptions, emits the existing event/data envelope once, unsubscribes and disconnects', () => {
    const gateway = new RealtimeGateway();
    const first = socket(); const second = socket();
    gateway.handleConnection(first.client); gateway.handleConnection(second.client);
    gateway.subscribe(first.client, { auditId: 'AUD-001' });
    gateway.subscribe(first.client, { nodeId: 'ESP32-01' });
    gateway.subscribe(second.client, { auditId: 'OTHER' });
    first.mock.send.mockClear(); second.mock.send.mockClear();
    gateway.publish(event);
    expect(first.mock.send).toHaveBeenCalledTimes(1);
    expect(first.mock.send).toHaveBeenCalledWith(JSON.stringify({ event: 'audit.evaluated', data: event }), expect.any(Function));
    expect(second.mock.send).not.toHaveBeenCalled();
    gateway.unsubscribe(first.client, { auditId: 'AUD-001' });
    gateway.unsubscribe(first.client, { nodeId: 'ESP32-01' });
    first.mock.send.mockClear(); gateway.publish(event);
    expect(first.mock.send).not.toHaveBeenCalled();
    gateway.subscribe(first.client, { auditId: 'AUD-001' });
    gateway.handleDisconnect(first.client); first.mock.send.mockClear(); gateway.publish(event);
    expect(first.mock.send).not.toHaveBeenCalled();
  });

  it.each([null, [], {}, { auditId: '' }, { auditId: 'x'.repeat(101) }, { nodeId: 'bad/node' },
    { auditId: 'AUD-001', nodeId: 'ESP32-01' }, { auditId: 'AUD-001', secret: true }])('rejects invalid subscribe/unsubscribe payload %p without joining a room', input => {
    const gateway = new RealtimeGateway(); const { client, mock } = socket();
    gateway.handleConnection(client); mock.send.mockClear();
    gateway.subscribe(client, input); gateway.unsubscribe(client, input);
    expect(mock.send).toHaveBeenCalledTimes(2);
    expect(mock.send).toHaveBeenLastCalledWith(JSON.stringify({ event: 'realtime.error', data: { code: 'INVALID_SUBSCRIPTION' } }), expect.any(Function));
    mock.send.mockClear(); gateway.publish(event); expect(mock.send).not.toHaveBeenCalled();
  });

  it('routes uncorrelated node changes only to node subscribers', () => {
    const gateway = new RealtimeGateway(); const { client, mock } = socket();
    gateway.handleConnection(client); gateway.subscribe(client, { nodeId: event.nodeId }); mock.send.mockClear();
    gateway.publish({ ...event, auditId: null, executionId: null, testCaseId: null,
      eventType: 'node.status.changed', payload: { previousStatus: 'ACTIVE', status: 'INACTIVE' } });
    expect(mock.send).toHaveBeenCalledTimes(1);
  });

  it('limits subscriptions and accepts audit labels used by the existing contracts', () => {
    const gateway = new RealtimeGateway(); const { client, mock } = socket();
    gateway.handleConnection(client);
    gateway.subscribe(client, { auditId: 'Auditoría de laboratorio' });
    expect(mock.send).toHaveBeenLastCalledWith(expect.stringContaining('realtime.subscribed'), expect.any(Function));
    for (let i = 0; i < 100; i++) gateway.subscribe(client, { auditId: 'audit-' + i });
    expect(mock.send).toHaveBeenLastCalledWith(expect.stringContaining('INVALID_SUBSCRIPTION'), expect.any(Function));
  });

  it('isolates broken, closed and slow sockets from healthy clients', () => {
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const gateway = new RealtimeGateway(); const bad = socket(); const good = socket();
    for (const { client } of [bad, good]) { gateway.handleConnection(client); gateway.subscribe(client, { auditId: 'AUD-001' }); }
    good.mock.send.mockClear(); bad.mock.send.mockImplementation(() => { throw new Error('secret'); });
    expect(() => gateway.publish(event)).not.toThrow(); expect(good.mock.send).toHaveBeenCalledTimes(1);
    bad.mock.send.mockReset(); bad.mock.readyState = WebSocket.CLOSED;
    gateway.publish(event); expect(bad.mock.send).not.toHaveBeenCalled();
    bad.mock.readyState = WebSocket.OPEN; bad.mock.bufferedAmount = 2 * 1024 * 1024;
    gateway.publish(event); expect(bad.mock.terminate).toHaveBeenCalledTimes(1);
    gateway.publish(event); expect(bad.mock.terminate).toHaveBeenCalledTimes(1);
  });
});
