import { computed, inject, Injectable, OnDestroy, signal } from '@angular/core';
import { Subscription } from 'rxjs';
import { WebSocketService } from '../../../core/realtime/websocket.service';
import { ExecutionStatusChangedEvent } from '../../dashboard/models/execution.model';
import {
  AuditEvaluatedEvent,
  EvaluationResult,
  EvidenceStoredEvent,
  RealtimeAuditRecord,
  RealtimeTimeRange,
} from '../models/realtime-event.model';

@Injectable({
  providedIn: 'root',
})
export class RealtimeEventsFacade implements OnDestroy {
  private readonly wsService = inject(WebSocketService);
  private readonly subscriptions = new Subscription();

  // State Signals
  private readonly recordsState = signal<RealtimeAuditRecord[]>([]);
  readonly filterSearch = signal<string>('');
  readonly filterAuditId = signal<string>('');
  readonly filterNodeId = signal<string>('');
  readonly filterEvaluation = signal<'ALL' | EvaluationResult>('ALL');
  readonly filterTimeRange = signal<RealtimeTimeRange>('all');

  // Public Readonly Signals
  readonly records = this.recordsState.asReadonly();

  // Computed Counters
  readonly totalCount = computed(() => this.recordsState().length);

  readonly passCount = computed(
    () => this.recordsState().filter((r) => r.evaluation === 'PASS').length
  );

  readonly failCount = computed(
    () => this.recordsState().filter((r) => r.evaluation === 'FAIL').length
  );

  readonly errorCount = computed(
    () => this.recordsState().filter((r) => r.evaluation === 'ERROR').length
  );

  // Filtered Events
  readonly filteredRecords = computed(() => {
    const all = this.recordsState();
    const searchTerm = this.filterSearch().toLowerCase().trim();
    const auditTerm = this.filterAuditId().toLowerCase().trim();
    const nodeTerm = this.filterNodeId().toLowerCase().trim();
    const evalFilter = this.filterEvaluation();
    const timeRange = this.filterTimeRange();

    const now = Date.now();
    let maxAgeMs = Infinity;
    if (timeRange === '15m') maxAgeMs = 15 * 60 * 1000;
    else if (timeRange === '1h') maxAgeMs = 60 * 60 * 1000;
    else if (timeRange === '24h') maxAgeMs = 24 * 60 * 60 * 1000;

    return all.filter((record) => {
      if (searchTerm && ![record.auditId, record.nodeId, record.sourceNodeId]
        .some((value) => value.toLowerCase().includes(searchTerm))) {
        return false;
      }
      // Audit filter
      if (auditTerm && !record.auditId.toLowerCase().includes(auditTerm)) {
        return false;
      }

      // Node filter
      if (
        nodeTerm &&
        !record.nodeId.toLowerCase().includes(nodeTerm) &&
        !record.sourceNodeId.toLowerCase().includes(nodeTerm)
      ) {
        return false;
      }

      // Evaluation filter
      if (evalFilter !== 'ALL' && record.evaluation !== evalFilter) {
        return false;
      }

      // Time range filter
      if (maxAgeMs !== Infinity) {
        const recordTime = new Date(record.timestamp).getTime();
        if (isNaN(recordTime) || now - recordTime > maxAgeMs) {
          return false;
        }
      }

      return true;
    });
  });

  constructor() {
    this.initListeners();
  }

  handleExecutionStatusChanged(event: ExecutionStatusChangedEvent): void {
    const execId = event.executionId ?? `event-${event.occurredAt}`;

    this.recordsState.update((current) => {
      const idx = current.findIndex((r) => r.executionId === execId);
      if (idx >= 0) {
        const updated = [...current];
        updated[idx] = {
          ...updated[idx],
          executionStatus: event.payload.status,
          expectedResult: event.payload.expectedResult ?? updated[idx].expectedResult,
          observedResult: event.payload.observedResult ?? updated[idx].observedResult,
          timestamp: event.occurredAt,
        };
        return updated;
      }

      const newRecord: RealtimeAuditRecord = {
        executionId: execId,
        auditId: event.auditId ?? 'audit-unspecified',
        testCaseId: event.testCaseId ?? 'tc-unspecified',
        nodeId: event.nodeId,
        sourceNodeId: event.payload.sourceNodeId,
        targetId: event.payload.targetId,
        expectedResult: event.payload.expectedResult,
        observedResult: event.payload.observedResult,
        executionStatus: event.payload.status,
        evaluation: null,
        timestamp: event.occurredAt,
      };

      return [newRecord, ...current];
    });
  }

  handleEvidenceStored(event: EvidenceStoredEvent): void {
    if (!event?.payload) return;
    const execId = event.executionId ?? `ev-${event.occurredAt}`;

    this.recordsState.update((current) => {
      const idx = current.findIndex((r) => r.executionId === execId);
      if (idx >= 0) {
        const updated = [...current];
        updated[idx] = {
          ...updated[idx],
          executionStatus: event.payload.status ?? updated[idx].executionStatus,
          expectedResult: event.payload.expectedResult ?? updated[idx].expectedResult,
          observedResult: event.payload.observedResult ?? updated[idx].observedResult,
          timestamp: event.occurredAt,
        };
        return updated;
      }

      const newRecord: RealtimeAuditRecord = {
        executionId: execId,
        auditId: event.auditId ?? 'audit-unspecified',
        testCaseId: event.testCaseId ?? 'tc-unspecified',
        nodeId: event.nodeId,
        sourceNodeId: event.payload.sourceNodeId,
        targetId: event.payload.targetId,
        expectedResult: event.payload.expectedResult,
        observedResult: event.payload.observedResult,
        executionStatus: event.payload.status,
        evaluation: null,
        timestamp: event.occurredAt,
      };

      return [newRecord, ...current];
    });
  }

  handleAuditEvaluated(event: AuditEvaluatedEvent): void {
    const execId = event.executionId ?? `eval-${event.occurredAt}`;

    this.recordsState.update((current) => {
      const idx = current.findIndex((r) => r.executionId === execId);
      if (idx >= 0) {
        const updated = [...current];
        updated[idx] = {
          ...updated[idx],
          executionStatus: event.payload.status,
          expectedResult: event.payload.expectedResult ?? updated[idx].expectedResult,
          observedResult: event.payload.observedResult,
          evaluation: event.payload.evaluation,
          timestamp: event.occurredAt,
        };
        return updated;
      }

      const newRecord: RealtimeAuditRecord = {
        executionId: execId,
        auditId: event.auditId ?? 'audit-unspecified',
        testCaseId: event.testCaseId ?? 'tc-unspecified',
        nodeId: event.nodeId,
        sourceNodeId: event.payload.sourceNodeId,
        targetId: event.payload.targetId,
        expectedResult: event.payload.expectedResult,
        observedResult: event.payload.observedResult,
        executionStatus: event.payload.status,
        evaluation: event.payload.evaluation,
        timestamp: event.occurredAt,
      };

      return [newRecord, ...current];
    });
  }

  setAuditFilter(auditId: string): void {
    this.filterAuditId.set(auditId);
  }

  setSearchFilter(term: string): void {
    this.filterSearch.set(term);
  }

  setNodeFilter(nodeId: string): void {
    this.filterNodeId.set(nodeId);
  }

  setEvaluationFilter(evaluation: 'ALL' | EvaluationResult): void {
    this.filterEvaluation.set(evaluation);
  }

  setTimeRangeFilter(range: RealtimeTimeRange): void {
    this.filterTimeRange.set(range);
  }

  clearFilters(): void {
    this.filterSearch.set('');
    this.filterAuditId.set('');
    this.filterNodeId.set('');
    this.filterEvaluation.set('ALL');
    this.filterTimeRange.set('all');
  }

  clearRecords(): void {
    this.recordsState.set([]);
  }

  addManualRecord(record: RealtimeAuditRecord): void {
    this.recordsState.update((current) => [record, ...current]);
  }

  private initListeners(): void {
    this.subscriptions.add(
      this.wsService
        .onEvent<ExecutionStatusChangedEvent>('execution.status.changed')
        .subscribe((event) => {
          this.handleExecutionStatusChanged(event);
        })
    );

    this.subscriptions.add(
      this.wsService
        .onEvent<EvidenceStoredEvent>('evidence.stored')
        .subscribe((event) => {
          this.handleEvidenceStored(event);
        })
    );

    this.subscriptions.add(
      this.wsService
        .onEvent<AuditEvaluatedEvent>('audit.evaluated')
        .subscribe((event) => {
          this.handleAuditEvaluated(event);
        })
    );
  }

  ngOnDestroy(): void {
    this.subscriptions.unsubscribe();
  }
}
