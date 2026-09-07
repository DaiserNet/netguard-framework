import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Esp32Node } from '../../../nodes/models/node.model';
import { AuditPath, TopologyEdge, TopologyNode } from '../../../topology/models/topology.model';
import { TopologyFacade } from '../../../topology/facades/topology.facade';
import { TestCase } from '../../../test-cases/models/test-case.model';
import { DashboardFacade } from '../../facades/dashboard.facade';
import { ExecutionStatus, ExecutionTimelineStep, TestExecutionResponse } from '../../models/execution.model';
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
    selectedTestCase: ReturnType<typeof signal<TestCase | null>>;
    canDispatch: ReturnType<typeof signal<boolean>>;
    isDispatching: ReturnType<typeof signal<boolean>>;
    currentStatus: ReturnType<typeof signal<ExecutionStatus | null>>;
    currentExecution: ReturnType<typeof signal<TestExecutionResponse | null>>;
    dispatchSuccess: ReturnType<typeof signal<string | null>>;
    dispatchError: ReturnType<typeof signal<string | null>>;
    executionTimeline: ReturnType<typeof signal<ExecutionTimelineStep[]>>;
    nodesFacade: { nodes: ReturnType<typeof signal<Esp32Node[]>> };
  };

  let mockTopologyFacade: {
    loadTopology: ReturnType<typeof vi.fn>;
    setAuditPath: ReturnType<typeof vi.fn>;
    selectElement: ReturnType<typeof vi.fn>;
    nodes: ReturnType<typeof signal<TopologyNode[]>>;
    edges: ReturnType<typeof signal<TopologyEdge[]>>;
    selectedElementId: ReturnType<typeof signal<string | null>>;
    auditPath: ReturnType<typeof signal<AuditPath>>;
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
      selectedTestCase: signal(mockTestCase),
      canDispatch: signal(true),
      isDispatching: signal(false),
      currentStatus: signal<ExecutionStatus | null>('RECEIVED'),
      currentExecution: signal(null),
      dispatchSuccess: signal(null),
      dispatchError: signal(null),
      executionTimeline: signal(mockTimeline),
      nodesFacade: { nodes: signal([mockNode]) },
    };

    mockTopologyFacade = {
      loadTopology: vi.fn(),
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
    expect(el.textContent).toContain('Centro de Control de Auditoría');
    expect(el.textContent).toContain('Topología Lógica del Escenario');
    expect(el.textContent).toContain('Nodos Físicos ESP32');
    expect(el.textContent).toContain('Ciclo de Ejecución en Tiempo Real');
  });

  it('should trigger dispatchCurrentTest when onDispatch is invoked', () => {
    component.onDispatch();
    expect(mockDashboardFacade.dispatchCurrentTest).toHaveBeenCalled();
  });

  it('should select node when onNodeCardSelected is invoked', () => {
    component.onNodeCardSelected('esp32-01');
    expect(mockDashboardFacade.selectNode).toHaveBeenCalledWith('esp32-01');
  });
});
