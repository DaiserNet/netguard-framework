import { ComponentFixture, TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TopologyFacade } from '../../facades/topology.facade';
import {
  AuditPath,
  TopologyEdge,
  TopologyNode,
} from '../../models/topology.model';
import { TopologyPageComponent } from './topology-page.component';

describe('TopologyPageComponent', () => {
  let fixture: ComponentFixture<TopologyPageComponent>;
  let component: TopologyPageComponent;

  const mockNodes: TopologyNode[] = [
    {
      id: 'SEGMENT:vlan-users',
      resourceId: 'vlan-users',
      kind: 'SEGMENT',
      label: 'VLAN Users',
      type: 'INTERNAL',
      segmentId: null,
      status: null,
      cidr: '192.168.10.0/24',
    },
    {
      id: 'ESP32:esp32-01',
      resourceId: 'esp32-01',
      kind: 'ESP32',
      label: 'esp32-01',
      type: 'ESP32',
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
  ];

  const mockEdges: TopologyEdge[] = [];

  let mockFacade: {
    loadTopology: ReturnType<typeof vi.fn>;
    selectElement: ReturnType<typeof vi.fn>;
    setAuditPath: ReturnType<typeof vi.fn>;
    clearAuditPath: ReturnType<typeof vi.fn>;
    nodes: ReturnType<typeof signal<TopologyNode[]>>;
    edges: ReturnType<typeof signal<TopologyEdge[]>>;
    isLoading: ReturnType<typeof signal<boolean>>;
    error: ReturnType<typeof signal<string | null>>;
    selectedElementId: ReturnType<typeof signal<string | null>>;
    selectedElement: ReturnType<typeof signal<TopologyNode | null>>;
    originNodeId: ReturnType<typeof signal<string | null>>;
    targetAssetId: ReturnType<typeof signal<string | null>>;
    originNode: ReturnType<typeof signal<TopologyNode | null>>;
    originSegment: ReturnType<typeof signal<TopologyNode | null>>;
    targetAsset: ReturnType<typeof signal<TopologyNode | null>>;
    targetSegment: ReturnType<typeof signal<TopologyNode | null>>;
    auditPath: ReturnType<typeof signal<AuditPath>>;
  };

  beforeEach(async () => {
    mockFacade = {
      loadTopology: vi.fn(),
      selectElement: vi.fn(),
      setAuditPath: vi.fn(),
      clearAuditPath: vi.fn(),
      nodes: signal(mockNodes),
      edges: signal(mockEdges),
      isLoading: signal(false),
      error: signal(null),
      selectedElementId: signal(null),
      selectedElement: signal(null),
      originNodeId: signal(null),
      targetAssetId: signal(null),
      originNode: signal(null),
      originSegment: signal(null),
      targetAsset: signal(null),
      targetSegment: signal(null),
      auditPath: signal<AuditPath>({
        originNodeId: null,
        originSegmentId: null,
        targetAssetId: null,
        targetSegmentId: null,
      }),
    };

    await TestBed.configureTestingModule({
      imports: [TopologyPageComponent],
      providers: [{ provide: TopologyFacade, useValue: mockFacade }],
    }).compileComponents();

    fixture = TestBed.createComponent(TopologyPageComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should call facade.loadTopology on init', () => {
    expect(mockFacade.loadTopology).toHaveBeenCalled();
  });

  it('should render page title and path selector', () => {
    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Topología de red');
    expect(el.textContent).toContain('Ruta de auditoría');
    expect(el.textContent).toContain('Origen:');
    expect(el.textContent).toContain('Destino:');
  });

  it('should display selected audit origin and target in the bar', () => {
    mockFacade.originNode.set(mockNodes[1]);
    mockFacade.originSegment.set(mockNodes[0]);
    mockFacade.targetAsset.set(mockNodes[2]);
    mockFacade.originNodeId.set('esp32-01');
    mockFacade.targetAssetId.set('db-server');
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('esp32-01');
    expect(el.textContent).toContain('VLAN Users');
    expect((el.querySelector('#topology-target') as HTMLSelectElement).value).toBe('db-server');
    expect(el.textContent).toContain('Database Server');
    expect(el.textContent).toContain('Limpiar ruta');
  });

  it('should display error message when facade.error is set', () => {
    mockFacade.error.set('Fallo de conexión');
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Fallo de conexión');
  });

  it('allows selecting an origin while keeping the current target', () => {
    mockFacade.targetAssetId.set('db-server');
    fixture.detectChanges();
    const select = fixture.nativeElement.querySelector('#topology-origin') as HTMLSelectElement;
    select.value = 'esp32-01';
    select.dispatchEvent(new Event('change'));
    expect(mockFacade.setAuditPath).toHaveBeenCalledWith('esp32-01', 'db-server');
  });

  it('allows selecting a target while keeping the current origin', () => {
    mockFacade.originNodeId.set('esp32-01');
    fixture.detectChanges();
    const select = fixture.nativeElement.querySelector('#topology-target') as HTMLSelectElement;
    select.value = 'db-server';
    select.dispatchEvent(new Event('change'));
    expect(mockFacade.setAuditPath).toHaveBeenCalledWith('esp32-01', 'db-server');
  });

  it('allows inspecting a network element without using the canvas', () => {
    const select = fixture.nativeElement.querySelector('#topology-element') as HTMLSelectElement;
    select.value = 'SEGMENT:vlan-users';
    select.dispatchEvent(new Event('change'));
    expect(mockFacade.selectElement).toHaveBeenCalledWith('SEGMENT:vlan-users');
  });

  it('disables selectors while loading and distinguishes empty topology from loading', () => {
    mockFacade.nodes.set([]);
    mockFacade.isLoading.set(true);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect((el.querySelector('#topology-origin') as HTMLSelectElement).disabled).toBe(true);
    expect(el.textContent).toContain('Actualizando el mapa');
    expect(el.textContent).not.toContain('Aún no hay elementos');
    mockFacade.isLoading.set(false);
    fixture.detectChanges();
    expect(el.textContent).toContain('Aún no hay elementos');
  });
});
