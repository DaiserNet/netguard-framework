import { TestBed } from '@angular/core/testing';
import { of, Subject, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { WebSocketService } from '../../../core/realtime/websocket.service';
import { NodesApiService } from '../data-access/nodes-api.service';
import { Esp32Node, NodeStatusChangedEvent } from '../models/node.model';
import { NodesFacade } from './nodes.facade';

describe('NodesFacade', () => {
  let facade: NodesFacade;
  let mockNodesApi: { getNodes: ReturnType<typeof vi.fn>; getNodeById: ReturnType<typeof vi.fn> };
  let mockWsService: {
    onEvent: ReturnType<typeof vi.fn>;
    subscribeToNode: ReturnType<typeof vi.fn>;
    unsubscribeFromNode: ReturnType<typeof vi.fn>;
  };
  let wsEventSubject: Subject<unknown>;

  const initialNodes: Esp32Node[] = [
    {
      nodeId: 'esp32-01',
      firmwareVersion: '1.0.0',
      ip: '192.168.10.2',
      logicalSegment: 'VLAN_USERS',
      status: 'ACTIVE',
      lastActivityAt: '2026-09-06T18:00:00.000Z',
      errorReason: null,
      registeredAt: '2026-09-06T17:00:00.000Z',
    },
    {
      nodeId: 'esp32-02',
      firmwareVersion: '1.0.0',
      ip: '192.168.20.2',
      logicalSegment: 'VLAN_APP',
      status: 'INACTIVE',
      lastActivityAt: '2026-09-06T17:30:00.000Z',
      errorReason: null,
      registeredAt: '2026-09-06T17:00:00.000Z',
    },
  ];

  beforeEach(() => {
    wsEventSubject = new Subject();

    mockNodesApi = {
      getNodes: vi.fn().mockReturnValue(of(initialNodes)),
      getNodeById: vi.fn(),
    };

    mockWsService = {
      onEvent: vi.fn().mockReturnValue(wsEventSubject.asObservable()),
      subscribeToNode: vi.fn(),
      unsubscribeFromNode: vi.fn(),
    };

    TestBed.configureTestingModule({
      providers: [
        NodesFacade,
        { provide: NodesApiService, useValue: mockNodesApi },
        { provide: WebSocketService, useValue: mockWsService },
      ],
    });

    facade = TestBed.inject(NodesFacade);
  });

  it('should have initial empty state before loadNodes is called', () => {
    expect(facade.nodes()).toEqual([]);
    expect(facade.isLoading()).toBe(false);
    expect(facade.error()).toBeNull();
    expect(facade.totalCount()).toBe(0);
    expect(facade.activeNodes()).toEqual([]);
  });

  it('should load nodes and update computed signals', () => {
    facade.loadNodes();

    expect(mockNodesApi.getNodes).toHaveBeenCalled();
    expect(facade.nodes().length).toBe(2);
    expect(facade.totalCount()).toBe(2);
    expect(facade.activeNodes().length).toBe(1);
    expect(facade.activeNodes()[0].nodeId).toBe('esp32-01');
    expect(facade.inactiveNodes().length).toBe(1);
    expect(facade.inactiveNodes()[0].nodeId).toBe('esp32-02');
    expect(facade.isLoading()).toBe(false);

    // Should have subscribed each node to WS
    expect(mockWsService.subscribeToNode).toHaveBeenCalledWith('esp32-01');
    expect(mockWsService.subscribeToNode).toHaveBeenCalledWith('esp32-02');
  });

  it('should handle error when loadNodes fails', () => {
    mockNodesApi.getNodes.mockReturnValue(throwError(() => new Error('Network error')));

    facade.loadNodes();

    expect(facade.isLoading()).toBe(false);
    expect(facade.error()).toBe('Network error');
    expect(facade.nodes()).toEqual([]);
  });

  it('should update node status reactively upon WebSocket node.status.changed event without reload', () => {
    facade.loadNodes();

    const changeEvent: NodeStatusChangedEvent = {
      eventType: 'node.status.changed',
      version: 1,
      occurredAt: '2026-09-06T18:05:00.000Z',
      nodeId: 'esp32-01',
      auditId: null,
      executionId: null,
      testCaseId: null,
      payload: {
        previousStatus: 'ACTIVE',
        status: 'EXECUTING',
      },
    };

    // Emit event from WS subject
    wsEventSubject.next(changeEvent);

    const updatedNode = facade.nodes().find((n) => n.nodeId === 'esp32-01');
    expect(updatedNode?.status).toBe('EXECUTING');
    expect(updatedNode?.lastActivityAt).toBe('2026-09-06T18:05:00.000Z');

    expect(facade.activeNodes().length).toBe(0);
    expect(facade.executingNodes().length).toBe(1);
    expect(facade.executingNodes()[0].nodeId).toBe('esp32-01');
  });

  it('should allow selecting a node and compute selectedNode correctly', () => {
    facade.loadNodes();
    expect(facade.selectedNode()).toBeNull();

    facade.selectNode('esp32-02');
    expect(facade.selectedNode()?.nodeId).toBe('esp32-02');
    expect(facade.selectedNode()?.status).toBe('INACTIVE');

    facade.selectNode(null);
    expect(facade.selectedNode()).toBeNull();
  });
});
