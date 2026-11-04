import { HttpErrorResponse } from '@angular/common/http';
import { computed, inject, Injectable, OnDestroy, signal } from '@angular/core';
import { catchError, Observable, Subscription, tap, throwError } from 'rxjs';
import { WebSocketService } from '../../../core/realtime/websocket.service';
import { NodesFacade } from '../../nodes/facades/nodes.facade';
import { AuditEvaluatedEvent, EvidenceStoredEvent } from '../../realtime/models/realtime-event.model';
import { TestCasesFacade } from '../../test-cases/facades/test-cases.facade';
import { ExecutionsApiService } from '../data-access/executions-api.service';
import {
  DashboardTestCaseExecutionRecord,
  DashboardTestCaseItem,
  ExecutionStatus,
  ExecutionStatusChangedEvent,
  ExecutionTimelineStep,
  TestExecutionResponse,
} from '../models/execution.model';

export interface ExecutionLogEntry {
  readonly timestamp: string;
  readonly status: ExecutionStatus;
  readonly detail?: string;
}

const ORDERED_STEPS: ExecutionStatus[] = ['SENT', 'RECEIVED', 'RUNNING', 'COMPLETED'];
const DASHBOARD_EXECUTIONS_STORAGE_KEY = 'netguard_dashboard_executions_v1';

@Injectable({
  providedIn: 'root',
})
export class DashboardFacade implements OnDestroy {
  private readonly executionsApi = inject(ExecutionsApiService);
  private readonly wsService = inject(WebSocketService);
  readonly nodesFacade = inject(NodesFacade);
  readonly testCasesFacade = inject(TestCasesFacade);
  private readonly subscriptions = new Subscription();

  // Selection & Execution State Signals
  private readonly selectedNodeIdState = signal<string | null>(null);
  private readonly selectedTestCaseIdState = signal<string | null>(null);
  private readonly currentExecutionState = signal<TestExecutionResponse | null>(null);
  private readonly currentStatusState = signal<ExecutionStatus | null>(null);
  private readonly isDispatchingState = signal<boolean>(false);
  private readonly dispatchErrorState = signal<string | null>(null);
  private readonly dispatchSuccessState = signal<string | null>(null);
  private readonly logsState = signal<ExecutionLogEntry[]>([]);
  private readonly executionsByTestCaseState = signal<
    Record<string, DashboardTestCaseExecutionRecord>
  >({});

  // Public Readonly Signals
  readonly selectedNodeId = this.selectedNodeIdState.asReadonly();
  readonly selectedTestCaseId = this.selectedTestCaseIdState.asReadonly();
  readonly currentExecution = this.currentExecutionState.asReadonly();
  readonly currentStatus = this.currentStatusState.asReadonly();
  readonly isDispatching = this.isDispatchingState.asReadonly();
  readonly dispatchError = this.dispatchErrorState.asReadonly();
  readonly dispatchSuccess = this.dispatchSuccessState.asReadonly();
  readonly logs = this.logsState.asReadonly();
  readonly executionsByTestCase = this.executionsByTestCaseState.asReadonly();

  // Computed Derived Signals
  readonly activeNodes = computed(() => this.nodesFacade.activeNodes());

  readonly selectedNode = computed(
    () => this.activeNodes().find((n) => n.nodeId === this.selectedNodeIdState()) ?? null
  );

  readonly availableTestCases = computed(() => {
    const node = this.selectedNode();
    const allCases = this.testCasesFacade.testCases();
    if (!node) return allCases;
    return allCases.filter((tc) => tc.sourceNodeId === node.nodeId);
  });

  readonly selectedTestCase = computed(
    () => this.availableTestCases().find((tc) => tc.id === this.selectedTestCaseIdState()) ?? null
  );

  readonly dashboardTestCases = computed<DashboardTestCaseItem[]>(() => {
    const cases = this.availableTestCases();
    const execMap = this.executionsByTestCaseState();

    return cases.map((tc) => {
      const record = execMap[tc.id];
      return {
        ...tc,
        executionId: record?.executionId ?? null,
        executionStatus: record?.status ?? 'IDLE',
        observedResult: record?.observedResult ?? null,
        evaluation: record?.evaluation ?? null,
        lastUpdatedAt: record?.updatedAt ?? null,
      };
    });
  });

  readonly canDispatch = computed(
    () =>
      !!this.selectedNode() &&
      this.selectedNode()?.status === 'ACTIVE' &&
      !!this.selectedTestCase() &&
      !this.isDispatchingState() &&
      this.currentStatusState() !== 'PENDING' &&
      this.currentStatusState() !== 'RUNNING' &&
      this.currentStatusState() !== 'SENT' &&
      this.currentStatusState() !== 'RECEIVED'
  );

  readonly executionTimeline = computed<ExecutionTimelineStep[]>(() => {
    const status = this.currentStatusState();
    const logs = this.logsState();

    return ORDERED_STEPS.map((step) => {
      const stepIndex = ORDERED_STEPS.indexOf(step);
      const currentIndex = status ? ORDERED_STEPS.indexOf(status) : -1;
      const isFailed = status === 'ERROR';

      const isCompleted = !isFailed && currentIndex > stepIndex;
      const isCurrent =
        (!isFailed && currentIndex === stepIndex) || (isFailed && step === 'RUNNING');

      const log = logs.find((l) => l.status === step);

      return {
        status: step,
        label: step,
        description: this.getStepDescription(step),
        timestamp: log?.timestamp,
        isCurrent,
        isCompleted,
        isFailed: isFailed && (currentIndex === -1 || stepIndex <= Math.max(0, currentIndex)),
      };
    });
  });

  constructor() {
    this.initRealtimeListener();
  }

  loadInitialData(): void {
    this.restorePersistedExecutions();
    this.nodesFacade.loadNodes();
    this.testCasesFacade.loadTestCases();
  }

  selectNode(nodeId: string | null): void {
    this.selectedNodeIdState.set(nodeId);
    // Auto-select first matching test case if current selected test case does not belong to node
    const currentCase = this.selectedTestCase();
    if (nodeId && (!currentCase || currentCase.sourceNodeId !== nodeId)) {
      const firstMatching = this.availableTestCases()[0];
      this.selectedTestCaseIdState.set(firstMatching?.id ?? null);
    }
  }

  selectTestCase(testCaseId: string | null): void {
    this.selectedTestCaseIdState.set(testCaseId);
    if (testCaseId) {
      const persisted = this.executionsByTestCaseState()[testCaseId];
      if (persisted) {
        this.currentStatusState.set(persisted.status);
      }
    }
  }

  dispatchCurrentTest(): Observable<TestExecutionResponse> {
    const node = this.selectedNode();
    const testCase = this.selectedTestCase();

    if (!node || node.status !== 'ACTIVE') {
      const errorMsg = 'Debe seleccionar un nodo en estado ACTIVE para iniciar la prueba.';
      this.dispatchErrorState.set(errorMsg);
      return throwError(() => new Error(errorMsg));
    }

    if (!testCase) {
      const errorMsg = 'Debe seleccionar un caso de prueba.';
      this.dispatchErrorState.set(errorMsg);
      return throwError(() => new Error(errorMsg));
    }

    this.isDispatchingState.set(true);
    this.dispatchErrorState.set(null);
    this.dispatchSuccessState.set(null);

    const now = new Date().toISOString();
    this.logsState.set([
      { timestamp: now, status: 'SENT', detail: 'Orden enviada desde Dashboard a API' },
    ]);

    return this.executionsApi.executeTestCase(testCase.id, node.nodeId).pipe(
      tap((response) => {
        this.currentExecutionState.set(response);
        this.currentStatusState.set(response.status);
        this.isDispatchingState.set(false);
        this.dispatchSuccessState.set(
          `Prueba despachada al nodo ${response.nodeId} con ID de ejecución ${response.executionId.slice(0, 8)}`
        );

        this.upsertExecutionRecord({
          testCaseId: testCase.id,
          executionId: response.executionId,
          nodeId: response.nodeId,
          status: response.status,
          expectedResult: testCase.expectedResult,
          observedResult: null,
          evaluation: null,
          updatedAt: response.sentAt ?? response.createdAt,
        });
      }),
      catchError((err) => {
        this.isDispatchingState.set(false);
        const errorMsg = this.extractErrorMessage(err);
        this.dispatchErrorState.set(errorMsg);
        this.currentStatusState.set('ERROR');
        const errTime = new Date().toISOString();
        this.logsState.update((prev) => [
          ...prev,
          { timestamp: errTime, status: 'ERROR', detail: errorMsg },
        ]);

        this.upsertExecutionRecord({
          testCaseId: testCase.id,
          executionId: null,
          nodeId: node.nodeId,
          status: 'ERROR',
          expectedResult: testCase.expectedResult,
          observedResult: null,
          evaluation: 'ERROR',
          updatedAt: errTime,
        });

        return throwError(() => new Error(errorMsg));
      })
    );
  }

  resetExecution(): void {
    this.currentExecutionState.set(null);
    this.currentStatusState.set(null);
    this.dispatchErrorState.set(null);
    this.dispatchSuccessState.set(null);
    this.logsState.set([]);
  }

  handleExecutionStatusChanged(event: ExecutionStatusChangedEvent): void {
    if (!event?.payload) return;

    const current = this.currentExecutionState();
    const selectedCase = this.selectedTestCase();

    const targetTestCaseId =
      event.testCaseId ??
      (current && current.executionId === event.executionId ? current.testCaseId : null) ??
      selectedCase?.id ??
      null;

    if (targetTestCaseId) {
      const existing = this.executionsByTestCaseState()[targetTestCaseId];
      this.upsertExecutionRecord({
        testCaseId: targetTestCaseId,
        executionId: event.executionId ?? existing?.executionId ?? null,
        nodeId: event.nodeId,
        status: event.payload.status,
        expectedResult: event.payload.expectedResult ?? existing?.expectedResult ?? null,
        observedResult: event.payload.observedResult ?? existing?.observedResult ?? null,
        evaluation: existing?.evaluation ?? null,
        updatedAt: event.occurredAt,
      });
    }

    const matchesExecution =
      (current && current.executionId === event.executionId) ||
      (selectedCase && selectedCase.id === event.testCaseId);

    if (matchesExecution) {
      this.currentStatusState.set(event.payload.status);
      this.logsState.update((prev) => [
        ...prev,
        {
          timestamp: event.occurredAt,
          status: event.payload.status,
          detail: `Nodo: ${event.nodeId} | Origen: ${event.payload.sourceNodeId} → Destino: ${event.payload.targetId}`,
        },
      ]);
    }
  }

  handleEvidenceStored(event: EvidenceStoredEvent): void {
    if (!event?.payload) return;

    const current = this.currentExecutionState();
    const selectedCase = this.selectedTestCase();

    const targetTestCaseId =
      event.testCaseId ??
      (current && current.executionId === event.executionId ? current.testCaseId : null) ??
      selectedCase?.id ??
      null;

    if (targetTestCaseId) {
      const existing = this.executionsByTestCaseState()[targetTestCaseId];
      this.upsertExecutionRecord({
        testCaseId: targetTestCaseId,
        executionId: event.executionId ?? existing?.executionId ?? null,
        nodeId: event.nodeId,
        status: event.payload.status ?? existing?.status ?? 'COMPLETED',
        expectedResult: event.payload.expectedResult ?? existing?.expectedResult ?? null,
        observedResult: event.payload.observedResult ?? existing?.observedResult ?? null,
        evaluation: existing?.evaluation ?? null,
        updatedAt: event.occurredAt,
      });
    }

    const matchesExecution =
      (current && current.executionId === event.executionId) ||
      (selectedCase && selectedCase.id === event.testCaseId);

    if (matchesExecution) {
      this.logsState.update((prev) => [
        ...prev,
        {
          timestamp: event.occurredAt,
          status: event.payload.status ?? 'COMPLETED',
          detail: `Evidencia almacenada (${event.payload.telemetryId.slice(0, 8)}...) | Resultado observado: ${event.payload.observedResult ?? 'N/A'}`,
        },
      ]);
    }
  }

  handleAuditEvaluated(event: AuditEvaluatedEvent): void {
    if (!event?.payload) return;

    const current = this.currentExecutionState();
    const selectedCase = this.selectedTestCase();

    const targetTestCaseId =
      event.testCaseId ??
      (current && current.executionId === event.executionId ? current.testCaseId : null) ??
      selectedCase?.id ??
      null;

    if (targetTestCaseId) {
      const existing = this.executionsByTestCaseState()[targetTestCaseId];
      this.upsertExecutionRecord({
        testCaseId: targetTestCaseId,
        executionId: event.executionId ?? existing?.executionId ?? null,
        nodeId: event.nodeId,
        status: event.payload.status,
        expectedResult: event.payload.expectedResult ?? existing?.expectedResult ?? null,
        observedResult: event.payload.observedResult ?? existing?.observedResult ?? null,
        evaluation: event.payload.evaluation,
        updatedAt: event.occurredAt,
      });
    }

    const matchesExecution =
      (current && current.executionId === event.executionId) ||
      (selectedCase && selectedCase.id === event.testCaseId);

    if (matchesExecution) {
      this.currentStatusState.set(event.payload.status);
    }
  }

  restorePersistedExecutions(): void {
    try {
      if (typeof localStorage === 'undefined') return;
      const raw = localStorage.getItem(DASHBOARD_EXECUTIONS_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        this.executionsByTestCaseState.set(
          parsed as Record<string, DashboardTestCaseExecutionRecord>
        );
      }
    } catch {
      // Ignore malformed storage
    }
  }

  private upsertExecutionRecord(record: DashboardTestCaseExecutionRecord): void {
    this.executionsByTestCaseState.update((current) => {
      const next = {
        ...current,
        [record.testCaseId]: record,
      };
      this.persistExecutions(next);
      return next;
    });
  }

  private persistExecutions(
    records: Record<string, DashboardTestCaseExecutionRecord>
  ): void {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(DASHBOARD_EXECUTIONS_STORAGE_KEY, JSON.stringify(records));
      }
    } catch {
      // Ignore storage quota or SSR errors
    }
  }

  private initRealtimeListener(): void {
    this.subscriptions.add(
      this.wsService
        .onEvent<ExecutionStatusChangedEvent>('execution.status.changed')
        .subscribe((event) => {
          if (!event?.eventType || event.eventType === 'execution.status.changed') {
            this.handleExecutionStatusChanged(event);
          }
        })
    );

    this.subscriptions.add(
      this.wsService
        .onEvent<EvidenceStoredEvent>('evidence.stored')
        .subscribe((event) => {
          if (!event?.eventType || event.eventType === 'evidence.stored') {
            this.handleEvidenceStored(event);
          }
        })
    );

    this.subscriptions.add(
      this.wsService
        .onEvent<AuditEvaluatedEvent>('audit.evaluated')
        .subscribe((event) => {
          if (event?.eventType === 'audit.evaluated') {
            this.handleAuditEvaluated(event);
          }
        })
    );
  }

  private extractErrorMessage(err: unknown): string {
    if (err instanceof HttpErrorResponse) {
      if (err.status === 409) {
        return 'Conflicto: Solo nodos en estado ACTIVE pueden iniciar una ejecución.';
      }
      if (err.status === 404) {
        return 'El nodo o caso de prueba no fue encontrado en el servidor.';
      }
      if (err.status === 503) {
        return 'Fallo en la comunicación MQTT con el broker EMQX para despachar la orden al ESP32.';
      }
      if (err.error?.message) {
        return Array.isArray(err.error.message)
          ? err.error.message.join(', ')
          : String(err.error.message);
      }
    }
    if (err instanceof Error) {
      return err.message;
    }
    return 'Error inesperado al ordenar la ejecución de la prueba.';
  }

  private getStepDescription(step: ExecutionStatus): string {
    switch (step) {
      case 'SENT':
        return 'Orden despachada por REST hacia el Backend y publicada a MQTT';
      case 'RECEIVED':
        return 'Comando recibido por el firmware del ESP32 en el laboratorio';
      case 'RUNNING':
        return 'Prueba física en curso sobre el canal y segmento auditado';
      case 'COMPLETED':
        return 'Telemetría generada y devuelta al Backend satisfactoriamente';
      case 'ERROR':
        return 'Error detectado en el despacho o ejecución física';
      default:
        return '';
    }
  }

  ngOnDestroy(): void {
    this.subscriptions.unsubscribe();
  }
}
