import { AuditEventsGateway } from '../../src/modules/events/audit-events.gateway';
import type { Server, WebSocket } from 'ws';

describe('AuditEventsGateway (HU-015 / NE-40)', () => {
  let gateway: AuditEventsGateway;

  beforeEach(() => {
    gateway = new AuditEventsGateway();
  });

  it('se inicializa correctamente en el hook afterInit', () => {
    const mockServer = { clients: new Set() } as unknown as Server;
    gateway.afterInit(mockServer);
    expect(gateway.server).toBe(mockServer);
  });

  it('maneja eventos de conexión y desconexión sin errores', () => {
    const mockClient = {} as unknown as WebSocket;
    expect(() => gateway.handleConnection(mockClient)).not.toThrow();
    expect(() => gateway.handleDisconnect(mockClient)).not.toThrow();
  });

  it('responde al mensaje ping con pong y timestamp', () => {
    const response = gateway.handlePing();
    expect(response.event).toBe('pong');
    expect(typeof response.timestamp).toBe('string');
  });

  it('emite mensajes a clientes WebSocket conectados en estado OPEN', () => {
    const sendMock1 = jest.fn<void, [string]>();
    const sendMock2 = jest.fn<void, [string]>();

    const clientOpen = { readyState: 1, send: sendMock1 } as unknown as WebSocket;
    const clientClosed = { readyState: 3, send: sendMock2 } as unknown as WebSocket;

    const mockServer = {
      clients: new Set([clientOpen, clientClosed]),
    } as unknown as Server;

    gateway.afterInit(mockServer);
    gateway.broadcast('test:event', { foo: 'bar' });

    expect(sendMock1).toHaveBeenCalledTimes(1);
    const sentData = (JSON.parse(sendMock1.mock.calls[0][0]) as { event: string; data: unknown; timestamp: string });
    expect(sentData.event).toBe('test:event');
    expect(sentData.data).toEqual({ foo: 'bar' });
    expect(typeof sentData.timestamp).toBe('string');

    expect(sendMock2).not.toHaveBeenCalled();
  });

  it('helpers específicos emiten los eventos correctos', () => {
    const sendMock = jest.fn<void, [string]>();
    const client = { readyState: 1, send: sendMock } as unknown as WebSocket;
    const mockServer = { clients: new Set([client]) } as unknown as Server;

    gateway.afterInit(mockServer);

    gateway.emitExecutionDispatched({ executionId: 'ex-1' });
    expect((JSON.parse(sendMock.mock.calls[0][0]) as { event: string }).event).toBe('execution:dispatched');

    gateway.emitExecutionCompleted({ verdict: 'PASS' });
    expect((JSON.parse(sendMock.mock.calls[1][0]) as { event: string }).event).toBe('execution:completed');

    gateway.emitNodeStatus({ status: 'ACTIVE' });
    expect((JSON.parse(sendMock.mock.calls[2][0]) as { event: string }).event).toBe('node:status');

    gateway.emitTelemetryReceived({ rttMs: 25 });
    expect((JSON.parse(sendMock.mock.calls[3][0]) as { event: string }).event).toBe('telemetry:received');
  });

  it('emite evento node.status.changed cuando una sonda (ESP32 u ORANGE_PI) transiciona de estado (BE-03)', () => {
    const sendMock = jest.fn<void, [string]>();
    const client = { readyState: 1, send: sendMock } as unknown as WebSocket;
    const mockServer = { clients: new Set([client]) } as unknown as Server;

    gateway.afterInit(mockServer);

    gateway.emitNodeStatus({
      nodeId: 'opi-edge-01',
      status: 'ACTIVE',
      previousStatus: 'INACTIVE',
      nodeType: 'ORANGE_PI',
      capabilities: ['TCP_CONNECT', 'DNS_CHECK', 'PCAP'],
      lastActivityAt: '2026-11-15T12:00:00.000Z',
    });

    expect(sendMock).toHaveBeenCalledTimes(2);
    const legacyFrame = JSON.parse(sendMock.mock.calls[0][0]) as { event: string; data: { nodeId: string } };
    const changedFrame = JSON.parse(sendMock.mock.calls[1][0]) as {
      event: string;
      data: {
        eventType: string;
        nodeId: string;
        status: string;
        nodeType: string;
        capabilities: string[];
        lastActivityAt: string;
        payload: { status: string; previousStatus: string };
      };
    };

    expect(legacyFrame.event).toBe('node:status');
    expect(changedFrame.event).toBe('node.status.changed');
    expect(changedFrame.data.eventType).toBe('node.status.changed');
    expect(changedFrame.data.nodeId).toBe('opi-edge-01');
    expect(changedFrame.data.status).toBe('ACTIVE');
    expect(changedFrame.data.nodeType).toBe('ORANGE_PI');
    expect(changedFrame.data.capabilities).toEqual(['TCP_CONNECT', 'DNS_CHECK', 'PCAP']);
    expect(changedFrame.data.lastActivityAt).toBe('2026-11-15T12:00:00.000Z');
    expect(changedFrame.data.payload.previousStatus).toBe('INACTIVE');
    expect(changedFrame.data.payload.status).toBe('ACTIVE');
  });

  it('emite ciclo completo de ejecucion execution:lifecycle y trazabilidad PCAP (BE-08)', () => {
    const sendMock = jest.fn<void, [string]>();
    const client = { readyState: 1, send: sendMock } as unknown as WebSocket;
    const mockServer = { clients: new Set([client]) } as unknown as Server;

    gateway.afterInit(mockServer);

    gateway.emitExecutionDispatched({
      executionId: 'f5fb065f-0005-8998-fe9f-f953b9a901ff',
      testCaseId: 'tc-edge-01',
      auditId: 'AUDIT-EDGE-01',
      nodeId: 'opi-edge-01',
      nodeType: 'ORANGE_PI',
      vector: 'PCAP',
      expectedResult: 'ALLOWED',
      status: 'SENT',
    });

    gateway.emitExecutionLifecycle({
      executionId: 'f5fb065f-0005-8998-fe9f-f953b9a901ff',
      testCaseId: 'tc-edge-01',
      auditId: 'AUDIT-EDGE-01',
      nodeId: 'opi-edge-01',
      nodeType: 'ORANGE_PI',
      vector: 'PCAP',
      status: 'RECEIVED',
    });

    gateway.emitExecutionLifecycle({
      executionId: 'f5fb065f-0005-8998-fe9f-f953b9a901ff',
      testCaseId: 'tc-edge-01',
      auditId: 'AUDIT-EDGE-01',
      nodeId: 'opi-edge-01',
      nodeType: 'ORANGE_PI',
      vector: 'PCAP',
      status: 'RUNNING',
    });

    gateway.emitExecutionCompleted({
      executionId: 'f5fb065f-0005-8998-fe9f-f953b9a901ff',
      testCaseId: 'tc-edge-01',
      auditId: 'AUDIT-EDGE-01',
      nodeId: 'opi-edge-01',
      nodeType: 'ORANGE_PI',
      vector: 'PCAP',
      status: 'COMPLETED',
      verdict: 'PASS',
      evaluation: 'PASS',
      observedResult: 'ALLOWED',
      expectedResult: 'ALLOWED',
      pcapEvidences: [
        {
          id: '11111111-1111-4111-8111-111111111111',
          fileName: 'capture.pcap',
          fileSizeBytes: 128,
          sha256Hash: 'a'.repeat(64),
          status: 'VERIFIED',
          downloadUrl: '/api/v1/evidence/pcap/11111111-1111-4111-8111-111111111111/download',
        },
      ],
    });

    const frames = sendMock.mock.calls.map(
      (call) => JSON.parse(call[0]) as { event: string; data: { status?: string; pcapEvidences?: unknown[] } },
    );

    const lifecycleStatuses = frames
      .filter((frame) => frame.event === 'execution:lifecycle')
      .map((frame) => frame.data.status);

    expect(lifecycleStatuses).toEqual(['SENT', 'RECEIVED', 'RUNNING', 'COMPLETED']);

    const completedFrame = frames.find(
      (frame) => frame.event === 'execution:lifecycle' && frame.data.status === 'COMPLETED',
    );
    expect(completedFrame?.data.pcapEvidences).toHaveLength(1);
    expect(frames.some((frame) => frame.event === 'audit.evaluated')).toBe(true);
  });
});
