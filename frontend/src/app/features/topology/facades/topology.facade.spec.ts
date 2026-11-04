import { TestBed } from '@angular/core/testing';
import { of, Subject, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { WebSocketService } from '../../../core/realtime/websocket.service';
import { ExecutionStatusChangedEvent } from '../../dashboard/models/execution.model';
import { NodeStatusChangedEvent } from '../../nodes/models/node.model';
import { AuditEvaluatedEvent } from '../../realtime/models/realtime-event.model';
import { TopologyApiService } from '../data-access/topology-api.service';
import { LogicalTopology } from '../models/topology.model';
import { TopologyFacade } from './topology.facade';

describe('TopologyFacade', () => {
  let facade: TopologyFacade;
  let mockTopologyApi: { getTopology: ReturnType<typeof vi.fn> };
  let mockWsService: {
    onEvent: ReturnType<typeof vi.fn>;
    subscribeToNode: ReturnType<typeof vi.fn>;
    unsubscribeFromNode: ReturnType<typeof vi.fn>;
  };
  let wsEventSubject: Subject<unknown>;

  const mockTopology: LogicalTopology = {
    nodes: [
      {
        id: 'SEGMENT:vlan-users',
        resourceId: 'vlan-users',
        kind: 'SEGMENT',
        label: 'VLAN Users',
        type: 'INTERNAL',
        segmentId: 'SEGMENT:vlan-users',
        status: null,
        cidr: '192.168.10.0/24',
      },
      {
        id: 'SEGMENT:vlan-db',
        resourceId: 'vlan-db',
        kind: 'SEGMENT',
        label: 'VLAN Database',
        type: 'RESTRICTED',
        segmentId: 'SEGMENT:vlan-db',
        status: null,
        cidr: '192.168.30.0/24',
      },
      {
        id: 'ESP32:esp32-01',
        resourceId: 'esp32-01',
        kind: 'ESP32',
        label: 'esp32-01',
        type: 'ESP32',
        logicalSegment: 'vlan-users',
        segmentId: 'SEGMENT:vlan-users',
        status: 'ACTIVE',
        ip: '192.168.10.2',
      },
      {
        id: 'ASSET:db-server',
        resourceId: 'db-server',
        kind: 'ASSET',
        label: 'Database Server',
        type: 'DATABASE',
        segmentId: 'SEGMENT:vlan-db',
        status: null,
        ip: '192.168.30.10',
      },
    ],
    edges: [
      {
        id: 'edge-1',
        source: 'SEGMENT:vlan-users',
        target: 'SEGMENT:vlan-db',
        relation: 'CONNECTS',
      },
    ],
  };

  beforeEach(() => {
    wsEventSubject = new Subject();

    mockTopologyApi = {
      getTopology: vi.fn().mockReturnValue(of(mockTopology)),
    };

    mockWsService = {
      onEvent: vi.fn().mockReturnValue(wsEventSubject.asObservable()),
      subscribeToNode: vi.fn(),
      unsubscribeFromNode: vi.fn(),
    };

    TestBed.configureTestingModule({
      providers: [
        TopologyFacade,
        { provide: TopologyApiService, useValue: mockTopologyApi },
        { provide: WebSocketService, useValue: mockWsService },
      ],
    });

    facade = TestBed.inject(TopologyFacade);
  });

  it('should initialize with empty topology and loading false', () => {
    expect(facade.topology().nodes).toEqual([]);
    expect(facade.isLoading()).toBe(false);
    expect(facade.error()).toBeNull();
  });

  it('should load topology, populate computed signals and subscribe to ESP32 nodes via WS', () => {
    facade.loadTopology();

    expect(mockTopologyApi.getTopology).toHaveBeenCalled();
    expect(facade.nodes().length).toBe(4);
    expect(facade.segments().length).toBe(2);
    expect(facade.esp32Nodes().length).toBe(1);
    expect(facade.assetNodes().length).toBe(1);
    expect(facade.edges().length).toBe(1);

    expect(mockWsService.subscribeToNode).toHaveBeenCalledWith('esp32-01');
  });

  it('should handle error when loading topology fails', () => {
    mockTopologyApi.getTopology.mockReturnValue(
      throwError(() => new Error('Server unavailable'))
    );

    facade.loadTopology();

    expect(facade.isLoading()).toBe(false);
    expect(facade.error()).toBe('Server unavailable');
  });

  it('should allow selecting an element and compute selectedElement', () => {
    facade.loadTopology();

    facade.selectElement('ESP32:esp32-01');
    expect(facade.selectedElement()?.id).toBe('ESP32:esp32-01');
    expect(facade.selectedElement()?.label).toBe('esp32-01');

    facade.selectElement(null);
    expect(facade.selectedElement()).toBeNull();
  });

  it('should configure audit path and compute origin and target segments', () => {
    facade.loadTopology();

    facade.setAuditPath('esp32-01', 'db-server');

    expect(facade.originNode()?.resourceId).toBe('esp32-01');
    expect(facade.originSegment()?.resourceId).toBe('vlan-users');
    expect(facade.targetAsset()?.resourceId).toBe('db-server');
    expect(facade.targetSegment()?.resourceId).toBe('vlan-db');

    const path = facade.auditPath();
    expect(path.originNodeId).toBe('esp32-01');
    expect(path.originSegmentId).toBe('vlan-users');
    expect(path.targetAssetId).toBe('db-server');
    expect(path.targetSegmentId).toBe('vlan-db');

    facade.clearAuditPath();
    expect(facade.originNode()).toBeNull();
    expect(facade.targetAsset()).toBeNull();
  });

  it('should update ESP32 node status reactively when WebSocket node.status.changed arrives', () => {
    facade.loadTopology();

    const changeEvent: NodeStatusChangedEvent = {
      eventType: 'node.status.changed',
      version: 1,
      occurredAt: '2026-09-06T18:10:00.000Z',
      nodeId: 'esp32-01',
      auditId: null,
      executionId: null,
      testCaseId: null,
      payload: {
        previousStatus: 'ACTIVE',
        status: 'EXECUTING',
      },
    };

    wsEventSubject.next(changeEvent);

    const updatedNode = facade.esp32Nodes().find((n) => n.resourceId === 'esp32-01');
    expect(updatedNode?.status).toBe('EXECUTING');
  });

  it('should update ESP32 node status dynamically on execution.status.changed and audit.evaluated events', () => {
    facade.loadTopology();

    const execRunningEvent: ExecutionStatusChangedEvent = {
      eventType: 'execution.status.changed',
      version: 1,
      occurredAt: '2026-09-06T18:11:00.000Z',
      nodeId: 'esp32-01',
      auditId: 'audit-01',
      executionId: 'exec-01',
      testCaseId: 'tc-01',
      payload: {
        sourceNodeId: 'esp32-01',
        targetId: 'db-server',
        expectedResult: 'BLOCKED',
        observedResult: null,
        status: 'RUNNING',
      },
    };

    wsEventSubject.next(execRunningEvent);
    expect(facade.esp32Nodes().find((n) => n.resourceId === 'esp32-01')?.status).toBe('EXECUTING');

    const evaluatedEvent: AuditEvaluatedEvent = {
      eventType: 'audit.evaluated',
      version: 1,
      occurredAt: '2026-09-06T18:11:05.000Z',
      nodeId: 'esp32-01',
      auditId: 'audit-01',
      executionId: 'exec-01',
      testCaseId: 'tc-01',
      payload: {
        sourceNodeId: 'esp32-01',
        targetId: 'db-server',
        expectedResult: 'BLOCKED',
        observedResult: 'BLOCKED',
        status: 'COMPLETED',
        evaluation: 'PASS',
      },
    };

    wsEventSubject.next(evaluatedEvent);
    expect(facade.esp32Nodes().find((n) => n.resourceId === 'esp32-01')?.status).toBe('ACTIVE');
  });
});
