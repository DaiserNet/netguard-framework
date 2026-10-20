import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { WebSocketService } from '../../../core/realtime/websocket.service';
import { ExecutionStatusChangedEvent } from '../../dashboard/models/execution.model';
import { AuditEvaluatedEvent } from '../models/realtime-event.model';
import { RealtimeEventsFacade } from './realtime-events.facade';

describe('RealtimeEventsFacade', () => {
  let facade: RealtimeEventsFacade;
  let mockWsService: { onEvent: ReturnType<typeof vi.fn> };
  let executionEventSubject: Subject<ExecutionStatusChangedEvent>;
  let auditEvaluatedSubject: Subject<AuditEvaluatedEvent>;

  beforeEach(() => {
    executionEventSubject = new Subject();
    auditEvaluatedSubject = new Subject();

    mockWsService = {
      onEvent: vi.fn().mockImplementation((eventType: string) => {
        if (eventType === 'execution.status.changed') {
          return executionEventSubject.asObservable();
        }
        if (eventType === 'audit.evaluated') {
          return auditEvaluatedSubject.asObservable();
        }
        return new Subject().asObservable();
      }),
    };

    TestBed.configureTestingModule({
      providers: [
        RealtimeEventsFacade,
        { provide: WebSocketService, useValue: mockWsService },
      ],
    });

    facade = TestBed.inject(RealtimeEventsFacade);
  });

  it('should initialize with empty state and counters at 0', () => {
    expect(facade.records()).toEqual([]);
    expect(facade.totalCount()).toBe(0);
    expect(facade.passCount()).toBe(0);
    expect(facade.failCount()).toBe(0);
    expect(facade.errorCount()).toBe(0);
  });

  it('should ingest execution.status.changed event and create record', () => {
    const execEvent: ExecutionStatusChangedEvent = {
      eventType: 'execution.status.changed',
      version: 1,
      occurredAt: new Date().toISOString(),
      auditId: 'audit-01',
      executionId: 'exec-100',
      testCaseId: 'tc-100',
      nodeId: 'esp32-01',
      payload: {
        sourceNodeId: 'esp32-01',
        targetId: 'db-server',
        expectedResult: 'BLOCKED',
        observedResult: null,
        status: 'RUNNING',
      },
    };

    executionEventSubject.next(execEvent);

    expect(facade.records().length).toBe(1);
    const rec = facade.records()[0];
    expect(rec.executionId).toBe('exec-100');
    expect(rec.executionStatus).toBe('RUNNING');
    expect(rec.evaluation).toBeNull();
  });

  it('should update record when audit.evaluated event arrives with FAIL verdict', () => {
    const execEvent: ExecutionStatusChangedEvent = {
      eventType: 'execution.status.changed',
      version: 1,
      occurredAt: new Date().toISOString(),
      auditId: 'audit-01',
      executionId: 'exec-100',
      testCaseId: 'tc-100',
      nodeId: 'esp32-01',
      payload: {
        sourceNodeId: 'esp32-01',
        targetId: 'db-server',
        expectedResult: 'BLOCKED',
        observedResult: null,
        status: 'RUNNING',
      },
    };
    executionEventSubject.next(execEvent);

    const evalEvent: AuditEvaluatedEvent = {
      eventType: 'audit.evaluated',
      version: 1,
      occurredAt: new Date().toISOString(),
      auditId: 'audit-01',
      executionId: 'exec-100',
      testCaseId: 'tc-100',
      nodeId: 'esp32-01',
      payload: {
        sourceNodeId: 'esp32-01',
        targetId: 'db-server',
        expectedResult: 'BLOCKED',
        observedResult: 'ALLOWED',
        status: 'COMPLETED',
        evaluation: 'FAIL',
      },
    };
    auditEvaluatedSubject.next(evalEvent);

    expect(facade.records().length).toBe(1);
    const updated = facade.records()[0];
    expect(updated.executionStatus).toBe('COMPLETED');
    expect(updated.expectedResult).toBe('BLOCKED');
    expect(updated.observedResult).toBe('ALLOWED');
    expect(updated.evaluation).toBe('FAIL');

    expect(facade.failCount()).toBe(1);
    expect(facade.passCount()).toBe(0);
  });

  it('should filter events by evaluation result (FAIL only)', () => {
    facade.addManualRecord({
      executionId: 'e-1',
      auditId: 'audit-01',
      testCaseId: 'tc-1',
      nodeId: 'esp32-01',
      sourceNodeId: 'esp32-01',
      targetId: 'db-server',
      expectedResult: 'BLOCKED',
      observedResult: 'ALLOWED',
      executionStatus: 'COMPLETED',
      evaluation: 'FAIL',
      timestamp: new Date().toISOString(),
    });

    facade.addManualRecord({
      executionId: 'e-2',
      auditId: 'audit-01',
      testCaseId: 'tc-2',
      nodeId: 'esp32-02',
      sourceNodeId: 'esp32-02',
      targetId: 'api-gateway',
      expectedResult: 'ALLOWED',
      observedResult: 'ALLOWED',
      executionStatus: 'COMPLETED',
      evaluation: 'PASS',
      timestamp: new Date().toISOString(),
    });

    expect(facade.filteredRecords().length).toBe(2);

    facade.setEvaluationFilter('FAIL');
    expect(facade.filteredRecords().length).toBe(1);
    expect(facade.filteredRecords()[0].executionId).toBe('e-1');

    facade.setEvaluationFilter('PASS');
    expect(facade.filteredRecords().length).toBe(1);
    expect(facade.filteredRecords()[0].executionId).toBe('e-2');
  });

  it('should filter events by node and audit terms', () => {
    facade.addManualRecord({
      executionId: 'e-1',
      auditId: 'audit-alpha',
      testCaseId: 'tc-1',
      nodeId: 'esp32-01',
      sourceNodeId: 'esp32-01',
      targetId: 'db-server',
      expectedResult: 'BLOCKED',
      observedResult: 'BLOCKED',
      executionStatus: 'COMPLETED',
      evaluation: 'PASS',
      timestamp: new Date().toISOString(),
    });

    facade.setAuditFilter('alpha');
    expect(facade.filteredRecords().length).toBe(1);

    facade.setAuditFilter('beta');
    expect(facade.filteredRecords().length).toBe(0);

    facade.clearFilters();
    expect(facade.filteredRecords().length).toBe(1);
  });
});
