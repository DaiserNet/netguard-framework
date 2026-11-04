import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of, Subject, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { WebSocketService } from '../../../core/realtime/websocket.service';
import { NodesFacade } from '../../nodes/facades/nodes.facade';
import { Esp32Node } from '../../nodes/models/node.model';
import { AuditEvaluatedEvent } from '../../realtime/models/realtime-event.model';
import { TestCasesFacade } from '../../test-cases/facades/test-cases.facade';
import { TestCase } from '../../test-cases/models/test-case.model';
import { ExecutionsApiService } from '../data-access/executions-api.service';
import {
  ExecutionStatusChangedEvent,
  TestExecutionResponse,
} from '../models/execution.model';
import { DashboardFacade } from './dashboard.facade';

describe('DashboardFacade', () => {
  let facade: DashboardFacade;
  let mockExecutionsApi: { executeTestCase: ReturnType<typeof vi.fn> };
  let mockWsService: { onEvent: ReturnType<typeof vi.fn> };
  let wsEventSubject: Subject<unknown>;

  const activeNodes: Esp32Node[] = [
    {
      nodeId: 'esp32-01',
      firmwareVersion: '1.0.0',
      ip: '192.168.10.2',
      logicalSegment: 'VLAN_USERS',
      status: 'ACTIVE',
      lastActivityAt: new Date().toISOString(),
      errorReason: null,
      registeredAt: new Date().toISOString(),
    },
  ];

  const testCases: TestCase[] = [
    {
      id: 'tc-01',
      auditId: 'audit-01',
      sourceNodeId: 'esp32-01',
      targetId: 'db-server',
      protocol: 'TCP',
      port: 5432,
      vector: 'CONNECTIVITY',
      expectedResult: 'BLOCKED',
      createdAt: new Date().toISOString(),
    },
    {
      id: 'tc-02',
      auditId: 'audit-01',
      sourceNodeId: 'esp32-02',
      targetId: 'web-server',
      protocol: 'HTTP',
      port: null,
      vector: 'RECONNAISSANCE',
      expectedResult: 'ALLOWED',
      createdAt: new Date().toISOString(),
    },
  ];

  const executionResponse: TestExecutionResponse = {
    executionId: 'exec-999',
    testCaseId: 'tc-01',
    nodeId: 'esp32-01',
    status: 'SENT',
    createdAt: '2026-09-06T21:45:00.000Z',
    sentAt: '2026-09-06T21:45:01.000Z',
  };

  beforeEach(() => {
    try {
      localStorage.removeItem('netguard_dashboard_executions_v1');
    } catch {
      // Ignore if localStorage is unavailable
    }

    wsEventSubject = new Subject();

    mockExecutionsApi = {
      executeTestCase: vi.fn().mockReturnValue(of(executionResponse)),
    };

    mockWsService = {
      onEvent: vi.fn().mockReturnValue(wsEventSubject.asObservable()),
    };

    const mockNodesFacade = {
      loadNodes: vi.fn(),
      activeNodes: signal(activeNodes),
    };

    const mockTestCasesFacade = {
      loadTestCases: vi.fn(),
      testCases: signal(testCases),
    };

    TestBed.configureTestingModule({
      providers: [
        DashboardFacade,
        { provide: ExecutionsApiService, useValue: mockExecutionsApi },
        { provide: WebSocketService, useValue: mockWsService },
        { provide: NodesFacade, useValue: mockNodesFacade },
        { provide: TestCasesFacade, useValue: mockTestCasesFacade },
      ],
    });

    facade = TestBed.inject(DashboardFacade);
  });

  it('should filter available test cases matching the selected node', () => {
    facade.selectNode('esp32-01');

    expect(facade.selectedNode()?.nodeId).toBe('esp32-01');
    expect(facade.availableTestCases().length).toBe(1);
    expect(facade.availableTestCases()[0].id).toBe('tc-01');
    expect(facade.selectedTestCase()?.id).toBe('tc-01');
    expect(facade.canDispatch()).toBe(true);
  });

  it('should dispatch test execution and set status to SENT', () => {
    facade.selectNode('esp32-01');
    facade.selectTestCase('tc-01');

    facade.dispatchCurrentTest().subscribe((res) => {
      expect(res.executionId).toBe('exec-999');
    });

    expect(mockExecutionsApi.executeTestCase).toHaveBeenCalledWith('tc-01', 'esp32-01');
    expect(facade.currentStatus()).toBe('SENT');
    expect(facade.isDispatching()).toBe(false);
    expect(facade.dispatchSuccess()).toContain('Prueba despachada');
  });

  it('should update status reactively upon WebSocket execution.status.changed event', () => {
    facade.selectNode('esp32-01');
    facade.selectTestCase('tc-01');
    facade.dispatchCurrentTest().subscribe();

    const runningEvent: ExecutionStatusChangedEvent = {
      eventType: 'execution.status.changed',
      version: 1,
      occurredAt: '2026-09-06T21:45:05.000Z',
      auditId: 'audit-01',
      executionId: 'exec-999',
      testCaseId: 'tc-01',
      nodeId: 'esp32-01',
      payload: {
        sourceNodeId: 'esp32-01',
        targetId: 'db-server',
        expectedResult: 'BLOCKED',
        observedResult: null,
        status: 'RUNNING',
      },
    };

    wsEventSubject.next(runningEvent);
    expect(facade.currentStatus()).toBe('RUNNING');

    const completedEvent: ExecutionStatusChangedEvent = {
      ...runningEvent,
      occurredAt: '2026-09-06T21:45:10.000Z',
      payload: {
        ...runningEvent.payload,
        status: 'COMPLETED',
      },
    };

    wsEventSubject.next(completedEvent);
    expect(facade.currentStatus()).toBe('COMPLETED');
  });

  it('persists and restores per-test-case execution status and evaluation results (NE-53 / HU-013)', () => {
    facade.selectNode('esp32-01');
    facade.selectTestCase('tc-01');
    facade.dispatchCurrentTest().subscribe();

    const evaluatedEvent: AuditEvaluatedEvent = {
      eventType: 'audit.evaluated',
      version: 1,
      occurredAt: '2026-09-06T21:45:12.000Z',
      auditId: 'audit-01',
      executionId: 'exec-999',
      testCaseId: 'tc-01',
      nodeId: 'esp32-01',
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

    const row = facade.dashboardTestCases().find((tc) => tc.id === 'tc-01');
    expect(row?.executionStatus).toBe('COMPLETED');
    expect(row?.observedResult).toBe('BLOCKED');
    expect(row?.evaluation).toBe('PASS');

    // Verify localStorage persistence and restoration
    const raw = localStorage.getItem('netguard_dashboard_executions_v1');
    expect(raw).not.toBeNull();

    facade.restorePersistedExecutions();
    const restoredRow = facade.dashboardTestCases().find((tc) => tc.id === 'tc-01');
    expect(restoredRow?.executionStatus).toBe('COMPLETED');
    expect(restoredRow?.evaluation).toBe('PASS');
  });

  it('should prevent dispatch when no active node is selected', () => {
    facade.selectNode(null);

    facade.dispatchCurrentTest().subscribe({
      error: (err) => {
        expect(err.message).toContain('Debe seleccionar un nodo en estado ACTIVE');
      },
    });

    expect(mockExecutionsApi.executeTestCase).not.toHaveBeenCalled();
  });

  it('should handle dispatch error when backend returns failure', () => {
    mockExecutionsApi.executeTestCase.mockReturnValue(
      throwError(() => new Error('Communication failed'))
    );

    facade.selectNode('esp32-01');
    facade.selectTestCase('tc-01');

    facade.dispatchCurrentTest().subscribe({
      error: (err) => {
        expect(err.message).toBe('Communication failed');
      },
    });

    expect(facade.currentStatus()).toBe('ERROR');
    expect(facade.dispatchError()).toBe('Communication failed');
  });
});
