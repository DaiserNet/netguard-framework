import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { EMPTY, of } from 'rxjs';
import { provideRouter } from '@angular/router';
import { WebSocketService } from '../../../../core/realtime/websocket.service';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Esp32Node } from '../../../nodes/models/node.model';
import { AuditPath, TopologyEdge, TopologyNode } from '../../../topology/models/topology.model';
import { TopologyFacade } from '../../../topology/facades/topology.facade';
import { TestCase } from '../../../test-cases/models/test-case.model';
import { DashboardFacade } from '../../facades/dashboard.facade';
import {
  DashboardTestCaseItem,
  ExecutionStatus,
  ExecutionTimelineStep,
  TestExecutionResponse,
} from '../../models/execution.model';
import { DashboardPageComponent } from './dashboard-page.component';

describe('DashboardPageComponent', () => {
  let fixture: ComponentFixture<DashboardPageComponent>;
  let component: DashboardPageComponent;

  const mockNode: Esp32Node = {
    nodeId: 'esp32-01',
    firmwareVersion: '1.0.0',
    ip: '192.168.10.2',
    logicalSegment: 'VLAN_USERS',
    status: 'ACTIVE',
    lastActivityAt: new Date().toISOString(),
    errorReason: null,
    registeredAt: new Date().toISOString(),
  };

  const mockTestCase: TestCase = {
    id: 'tc-01',
    auditId: 'audit-01',
    sourceNodeId: 'esp32-01',
    targetId: 'db-server',
    protocol: 'TCP',
    port: 5432,
    vector: 'CONNECTIVITY',
    expectedResult: 'BLOCKED',
    createdAt: new Date().toISOString(),
  };

  const mockDashboardTestCaseItem: DashboardTestCaseItem = {
    ...mockTestCase,
    executionId: 'exec-01',
    executionStatus: 'COMPLETED',
    observedResult: 'BLOCKED',
    evaluation: 'PASS',
    lastUpdatedAt: new Date().toISOString(),
  };

  const mockTimeline: ExecutionTimelineStep[] = [
    {
      status: 'SENT',
      label: 'SENT',
      description: 'Enviado',
      isCurrent: false,
      isCompleted: true,
      isFailed: false,
    },
    {
      status: 'RECEIVED',
      label: 'RECEIVED',
      description: 'Recibido',
      isCurrent: true,
      isCompleted: false,
      isFailed: false,
    },
    {
      status: 'RUNNING',
      label: 'RUNNING',
      description: 'Ejecutando',
      isCurrent: false,
      isCompleted: false,
      isFailed: false,
    },
    {
      status: 'COMPLETED',
      label: 'COMPLETED',
      description: 'Completado',
      isCurrent: false,
      isCompleted: false,
      isFailed: false,
    },
  ];

  let mockDashboardFacade: {
    loadInitialData: ReturnType<typeof vi.fn>;
    selectNode: ReturnType<typeof vi.fn>;
    selectTestCase: ReturnType<typeof vi.fn>;
    dispatchCurrentTest: ReturnType<typeof vi.fn>;
    resetExecution: ReturnType<typeof vi.fn>;
    activeNodes: ReturnType<typeof signal<Esp32Node[]>>;
    selectedNodeId: ReturnType<typeof signal<string | null>>;
    selectedNode: ReturnType<typeof signal<Esp32Node | null>>;
    availableTestCases: ReturnType<typeof signal<TestCase[]>>;
    dashboardTestCases: ReturnType<typeof signal<DashboardTestCaseItem[]>>;
    selectedTestCase: ReturnType<typeof signal<TestCase | null>>;
    canDispatch: ReturnType<typeof signal<boolean>>;
    isDispatching: ReturnType<typeof signal<boolean>>;
    currentStatus: ReturnType<typeof signal<ExecutionStatus | null>>;
    currentExecution: ReturnType<typeof signal<TestExecutionResponse | null>>;
    dispatchSuccess: ReturnType<typeof signal<string | null>>;
    dispatchError: ReturnType<typeof signal<string | null>>;
    executionTimeline: ReturnType<typeof signal<ExecutionTimelineStep[]>>;
    nodesFacade: {
      nodes: ReturnType<typeof signal<Esp32Node[]>>;
      isLoading: ReturnType<typeof signal<boolean>>;
      error: ReturnType<typeof signal<string | null>>;
    };
  };

  let mockTopologyFacade: {
    loadTopology: ReturnType<typeof vi.fn>;
    setAuditPath: ReturnType<typeof vi.fn>;
    selectElement: ReturnType<typeof vi.fn>;
    nodes: ReturnType<typeof signal<TopologyNode[]>>;
    edges: ReturnType<typeof signal<TopologyEdge[]>>;
    selectedElementId: ReturnType<typeof signal<string | null>>;
    auditPath: ReturnType<typeof signal<AuditPath>>;
    isLoading: ReturnType<typeof signal<boolean>>;
    error: ReturnType<typeof signal<string | null>>;
  };

  beforeEach(async () => {
    mockDashboardFacade = {
      loadInitialData: vi.fn(),
      selectNode: vi.fn(),
      selectTestCase: vi.fn(),
      dispatchCurrentTest: vi.fn().mockReturnValue(of({} as TestExecutionResponse)),
      resetExecution: vi.fn(),
      activeNodes: signal([mockNode]),
      selectedNodeId: signal('esp32-01'),
      selectedNode: signal(mockNode),
      availableTestCases: signal([mockTestCase]),
      dashboardTestCases: signal([mockDashboardTestCaseItem]),
      selectedTestCase: signal(mockTestCase),
      canDispatch: signal(true),
      isDispatching: signal(false),
      currentStatus: signal<ExecutionStatus | null>('RECEIVED'),
      currentExecution: signal(null),
      dispatchSuccess: signal(null),
      dispatchError: signal(null),
      executionTimeline: signal(mockTimeline),
      nodesFacade: {
        nodes: signal([mockNode]),
        isLoading: signal(false),
        error: signal(null),
      },
    };

    mockTopologyFacade = {
      loadTopology: vi.fn(),
      isLoading: signal(false),
      error: signal(null),
      setAuditPath: vi.fn(),
      selectElement: vi.fn(),
      nodes: signal([]),
      edges: signal([]),
      selectedElementId: signal(null),
      auditPath: signal({
        originNodeId: 'esp32-01',
        originSegmentId: 'VLAN_USERS',
        targetAssetId: 'db-server',
        targetSegmentId: 'VLAN_DB',
      }),
    };

    await TestBed.configureTestingModule({
      imports: [DashboardPageComponent],
      providers: [
        provideRouter([]),
        { provide: WebSocketService, useValue: { isConnected: signal(false), onEvent: () => EMPTY } },
        { provide: DashboardFacade, useValue: mockDashboardFacade },
        { provide: TopologyFacade, useValue: mockTopologyFacade },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(DashboardPageComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should call loadInitialData and loadTopology on init', () => {
    expect(mockDashboardFacade.loadInitialData).toHaveBeenCalled();
    expect(mockTopologyFacade.loadTopology).toHaveBeenCalled();
  });

  it('should render page title, topology container, and progress tracker', () => {
    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Centro de control');
    expect(el.textContent).toContain('Topología de red');
    expect(el.textContent).toContain('Nodos ESP32');
    expect(el.textContent).toContain('Seguimiento de ejecución');
  });

  it('renders test cases list panel with execution status and evaluation results (NE-53 / HU-013)', () => {
    const panel = fixture.nativeElement.querySelector(
      '[data-testid="dashboard-test-cases-panel"]'
    ) as HTMLElement;
    expect(panel).not.toBeNull();
    expect(panel.textContent).toContain('Casos y resultados de prueba');
    expect(panel.textContent).toContain('tc-01');
    expect(panel.textContent).toContain('esp32-01 → db-server');
    expect(panel.textContent).toContain('COMPLETED');
    expect(panel.textContent).toContain('PASS');

    const selectBtn = panel.querySelector(
      '[data-testid="select-case-btn-tc-01"]'
    ) as HTMLButtonElement;
    expect(selectBtn).not.toBeNull();
    selectBtn.click();
    expect(mockDashboardFacade.selectNode).toHaveBeenCalledWith('esp32-01');
    expect(mockDashboardFacade.selectTestCase).toHaveBeenCalledWith('tc-01');
  });

  it('should trigger dispatchCurrentTest when onDispatch is invoked', () => {
    component.onDispatch();
    expect(mockDashboardFacade.dispatchCurrentTest).toHaveBeenCalled();
  });

  it('should select node when onNodeCardSelected is invoked', () => {
    component.onNodeCardSelected('esp32-01');
    expect(mockDashboardFacade.selectNode).toHaveBeenCalledWith('esp32-01');
  });

  it('shows an honest disconnected channel and no evaluation before telemetry arrives', () => {
    const summary = fixture.nativeElement.querySelector('.operational-summary') as HTMLElement;
    expect(summary.textContent).toContain('Reconectando');
    expect(summary.textContent).toContain('Sin resultados');
    expect(summary.textContent).not.toContain('Conforme');
  });

  it('disables refresh while node data is loading and displays the loading state', () => {
    mockDashboardFacade.nodesFacade.isLoading.set(true);
    fixture.detectChanges();
    expect((fixture.nativeElement.querySelector('.refresh-button') as HTMLButtonElement).disabled).toBe(true);
    expect(fixture.nativeElement.textContent).toContain('Actualizando nodos');
  });

  it('clears the highlighted audit route when the test case selection is removed', () => {
    mockDashboardFacade.selectedTestCase.set(null);
    fixture.detectChanges();
    expect(mockTopologyFacade.setAuditPath).toHaveBeenLastCalledWith(null, null);
  });

  it('updates map selection and selects the corresponding physical node', () => {
    component.onTopologyElementSelected('ESP32:esp32-01');
    expect(mockTopologyFacade.selectElement).toHaveBeenCalledWith('ESP32:esp32-01');
    expect(mockDashboardFacade.selectNode).toHaveBeenCalledWith('esp32-01');
  });
});
