import { Injectable, Logger } from '@nestjs/common';
import {
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
  type OnGatewayConnection,
  type OnGatewayDisconnect,
  type OnGatewayInit,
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

export interface PcapEvidenceGatewayRef {
  id: string;
  fileName: string;
  fileSizeBytes: number;
  sha256Hash: string;
  status: string;
  downloadUrl: string;
}

export interface ExecutionLifecycleNotification {
  executionId: string;
  auditId?: string | null;
  testCaseId?: string | null;
  nodeId: string;
  nodeType?: string;
  sourceNodeId?: string;
  targetId?: string;
  vector?: string;
  status: 'PENDING' | 'SENT' | 'RECEIVED' | 'RUNNING' | 'COMPLETED' | 'ERROR';
  verdict?: 'PASS' | 'FAIL' | 'ERROR' | null;
  expectedResult?: string | null;
  observedResult?: string | null;
  durationMs?: number | null;
  telemetryId?: string | null;
  evidenceId?: string | null;
  diagnostic?: string | null;
  forensicNote?: string | null;
  errorCode?: string | null;
  pcapEvidences?: PcapEvidenceGatewayRef[];
  timestamp?: string;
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
    this.logger.log('Canal WebSocket de telemetria y auditoria en tiempo real inicializado en /ws');
  }

  handleConnection(client: WebSocket, ..._args: unknown[]): void {
    void client;
    void _args;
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
          this.logger.warn(
            `Error al emitir evento '${event}' a cliente WebSocket: ${(error as Error).message}`,
          );
        }
      }
    }
  }

  emitExecutionLifecycle(data: ExecutionLifecycleNotification): void {
    const occurredAt =
      typeof data.timestamp === 'string' && data.timestamp
        ? data.timestamp
        : new Date().toISOString();
    const pcapRefs = Array.isArray(data.pcapEvidences) ? data.pcapEvidences : [];

    this.broadcast('execution:lifecycle', {
      executionId: data.executionId,
      auditId: data.auditId ?? null,
      testCaseId: data.testCaseId ?? null,
      nodeId: data.nodeId,
      nodeType: data.nodeType,
      vector: data.vector,
      status: data.status,
      verdict: data.verdict ?? null,
      observedResult: data.observedResult ?? null,
      durationMs: data.durationMs ?? null,
      evidenceId: data.evidenceId ?? null,
      telemetryId: data.telemetryId ?? null,
      errorCode: data.errorCode ?? null,
      pcapEvidences: pcapRefs,
      timestamp: occurredAt,
    });

    this.broadcast('execution.status.changed', {
      eventType: 'execution.status.changed',
      version: 1,
      occurredAt,
      timestamp: occurredAt,
      auditId: data.auditId ?? null,
      executionId: data.executionId,
      testCaseId: data.testCaseId ?? null,
      nodeId: data.nodeId,
      nodeType: data.nodeType,
      vector: data.vector,
      status: data.status,
      verdict: data.verdict ?? null,
      pcapEvidences: pcapRefs,
      payload: {
        sourceNodeId: data.sourceNodeId ?? data.nodeId,
        targetId: data.targetId ?? '',
        expectedResult: data.expectedResult ?? null,
        observedResult: data.observedResult ?? null,
        status: data.status,
        nodeType: data.nodeType,
        vector: data.vector,
        verdict: data.verdict ?? null,
        errorCode: data.errorCode ?? null,
        pcapEvidences: pcapRefs,
      },
    });
  }

  emitExecutionDispatched(data: unknown): void {
    this.broadcast('execution:dispatched', data);

    if (
      data &&
      typeof data === 'object' &&
      'executionId' in data &&
      typeof (data as { executionId?: unknown }).executionId === 'string' &&
      'nodeId' in data &&
      typeof (data as { nodeId?: unknown }).nodeId === 'string' &&
      'status' in data &&
      typeof (data as { status?: unknown }).status === 'string'
    ) {
      const record = data as Record<string, unknown>;
      const command =
        record.command && typeof record.command === 'object'
          ? (record.command as Record<string, unknown>)
          : undefined;
      this.emitExecutionLifecycle({
        executionId: record.executionId as string,
        auditId:
          typeof record.auditId === 'string'
            ? record.auditId
            : typeof command?.auditId === 'string'
              ? command.auditId
              : null,
        testCaseId: typeof record.testCaseId === 'string' ? record.testCaseId : null,
        nodeId: record.nodeId as string,
        nodeType: typeof record.nodeType === 'string' ? record.nodeType : undefined,
        sourceNodeId:
          typeof record.sourceNodeId === 'string' ? record.sourceNodeId : (record.nodeId as string),
        targetId:
          typeof record.targetId === 'string'
            ? record.targetId
            : typeof command?.targetId === 'string'
              ? command.targetId
              : '',
        vector:
          typeof record.vector === 'string'
            ? record.vector
            : typeof command?.vector === 'string'
              ? command.vector
              : undefined,
        status: record.status as ExecutionLifecycleNotification['status'],
        expectedResult: typeof record.expectedResult === 'string' ? record.expectedResult : null,
        timestamp:
          typeof record.sentAt === 'string'
            ? record.sentAt
            : typeof record.createdAt === 'string'
              ? record.createdAt
              : undefined,
      });
    }
  }

  emitExecutionCompleted(data: unknown): void {
    this.broadcast('execution:completed', data);

    if (
      data &&
      typeof data === 'object' &&
      'executionId' in data &&
      typeof (data as { executionId?: unknown }).executionId === 'string' &&
      'nodeId' in data &&
      typeof (data as { nodeId?: unknown }).nodeId === 'string'
    ) {
      const record = data as Record<string, unknown>;
      const verdict =
        record.verdict === 'PASS' || record.verdict === 'FAIL' || record.verdict === 'ERROR'
          ? record.verdict
          : null;
      const status: ExecutionLifecycleNotification['status'] =
        record.status === 'ERROR' || verdict === 'ERROR' ? 'ERROR' : 'COMPLETED';
      const occurredAt =
        typeof record.timestamp === 'string' && record.timestamp
          ? record.timestamp
          : new Date().toISOString();
      const pcapEvidences = Array.isArray(record.pcapEvidences)
        ? (record.pcapEvidences as PcapEvidenceGatewayRef[])
        : [];

      this.emitExecutionLifecycle({
        executionId: record.executionId as string,
        auditId: typeof record.auditId === 'string' ? record.auditId : null,
        testCaseId: typeof record.testCaseId === 'string' ? record.testCaseId : null,
        nodeId: record.nodeId as string,
        nodeType: typeof record.nodeType === 'string' ? record.nodeType : undefined,
        sourceNodeId:
          typeof record.sourceNodeId === 'string' ? record.sourceNodeId : (record.nodeId as string),
        targetId: typeof record.targetId === 'string' ? record.targetId : '',
        vector: typeof record.vector === 'string' ? record.vector : undefined,
        status,
        verdict,
        expectedResult: typeof record.expectedResult === 'string' ? record.expectedResult : null,
        observedResult: typeof record.observedResult === 'string' ? record.observedResult : null,
        durationMs: typeof record.durationMs === 'number' ? record.durationMs : null,
        telemetryId: typeof record.telemetryId === 'string' ? record.telemetryId : null,
        evidenceId: typeof record.evidenceId === 'string' ? record.evidenceId : null,
        diagnostic: typeof record.diagnostic === 'string' ? record.diagnostic : null,
        forensicNote: typeof record.forensicNote === 'string' ? record.forensicNote : null,
        pcapEvidences,
        timestamp: occurredAt,
      });

      if (typeof record.telemetryId === 'string') {
        this.broadcast('evidence.stored', {
          eventType: 'evidence.stored',
          version: 1,
          occurredAt,
          auditId: typeof record.auditId === 'string' ? record.auditId : null,
          executionId: record.executionId as string,
          testCaseId: typeof record.testCaseId === 'string' ? record.testCaseId : null,
          nodeId: record.nodeId as string,
          payload: {
            telemetryId: record.telemetryId,
            sourceNodeId:
              typeof record.sourceNodeId === 'string'
                ? record.sourceNodeId
                : (record.nodeId as string),
            targetId: typeof record.targetId === 'string' ? record.targetId : '',
            expectedResult:
              typeof record.expectedResult === 'string' ? record.expectedResult : null,
            observedResult:
              typeof record.observedResult === 'string' ? record.observedResult : null,
            durationMs: typeof record.durationMs === 'number' ? record.durationMs : null,
            status,
            pcapEvidences,
          },
        });
      }

      if (verdict) {
        this.broadcast('audit.evaluated', {
          eventType: 'audit.evaluated',
          version: 1,
          occurredAt,
          auditId: typeof record.auditId === 'string' ? record.auditId : null,
          executionId: record.executionId as string,
          testCaseId: typeof record.testCaseId === 'string' ? record.testCaseId : null,
          nodeId: record.nodeId as string,
          payload: {
            sourceNodeId:
              typeof record.sourceNodeId === 'string'
                ? record.sourceNodeId
                : (record.nodeId as string),
            targetId: typeof record.targetId === 'string' ? record.targetId : '',
            expectedResult:
              typeof record.expectedResult === 'string' ? record.expectedResult : null,
            observedResult:
              typeof record.observedResult === 'string' ? record.observedResult : null,
            status,
            evaluation: verdict,
            pcapEvidences,
          },
        });
      }
    }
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
