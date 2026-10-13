import { ComponentFixture, TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { provideRouter } from '@angular/router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NodesFacade } from '../../facades/nodes.facade';
import { Esp32Node } from '../../models/node.model';
import { NodesPageComponent } from './nodes-page.component';

describe('NodesPageComponent', () => {
  let fixture: ComponentFixture<NodesPageComponent>;
  let component: NodesPageComponent;

  const mockNodes: Esp32Node[] = [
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
    {
      nodeId: 'esp32-02',
      firmwareVersion: '1.0.0',
      ip: '192.168.20.2',
      logicalSegment: 'VLAN_APP',
      status: 'EXECUTING',
      lastActivityAt: new Date().toISOString(),
      errorReason: null,
      registeredAt: new Date().toISOString(),
    },
  ];

  let mockFacade: {
    loadNodes: ReturnType<typeof vi.fn>;
    selectNode: ReturnType<typeof vi.fn>;
    nodes: ReturnType<typeof signal<Esp32Node[]>>;
    isLoading: ReturnType<typeof signal<boolean>>;
    error: ReturnType<typeof signal<string | null>>;
    selectedNodeId: ReturnType<typeof signal<string | null>>;
    totalCount: ReturnType<typeof signal<number>>;
    activeNodes: ReturnType<typeof signal<Esp32Node[]>>;
    executingNodes: ReturnType<typeof signal<Esp32Node[]>>;
    inactiveNodes: ReturnType<typeof signal<Esp32Node[]>>;
    errorNodes: ReturnType<typeof signal<Esp32Node[]>>;
  };

  beforeEach(async () => {
    mockFacade = {
      loadNodes: vi.fn(),
      selectNode: vi.fn(),
      nodes: signal(mockNodes),
      isLoading: signal(false),
      error: signal(null),
      selectedNodeId: signal(null),
      totalCount: signal(2),
      activeNodes: signal([mockNodes[0]]),
      executingNodes: signal([mockNodes[1]]),
      inactiveNodes: signal([]),
      errorNodes: signal([]),
    };

    await TestBed.configureTestingModule({
      imports: [NodesPageComponent],
      providers: [provideRouter([]), { provide: NodesFacade, useValue: mockFacade }],
    }).compileComponents();

    fixture = TestBed.createComponent(NodesPageComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should call facade.loadNodes on init', () => {
    expect(mockFacade.loadNodes).toHaveBeenCalled();
  });

  it('should render metrics header correctly', () => {
    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Total de nodos');
    expect(el.textContent).toContain('Activos');
    expect(el.textContent).toContain('Ejecutando');
    expect(el.textContent).toContain('Inactivos');
    expect(el.textContent).toContain('Con error');
  });

  it('should render node list with nodes from facade', () => {
    const cards = fixture.nativeElement.querySelectorAll('app-node-card');
    expect(cards.length).toBe(2);
  });

  it('should display error banner if facade.error is present', () => {
    mockFacade.error.set('Error al conectar con el servidor');
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Error al conectar con el servidor');
  });

  it('shows selected node details and its availability', () => {
    mockFacade.selectedNodeId.set('esp32-01');
    fixture.detectChanges();
    const panel = fixture.nativeElement.querySelector('.node-inspection') as HTMLElement;
    expect(panel.textContent).toContain('192.168.10.2');
    expect(panel.textContent).toContain('VLAN_USERS');
    expect(panel.textContent).toContain('Disponible para auditoría');
    mockFacade.selectedNodeId.set('esp32-02');
    fixture.detectChanges();
    expect(panel.textContent).toContain('Prueba en curso');
  });

  it('does not display a misleading empty inventory while loading', () => {
    mockFacade.nodes.set([]);
    mockFacade.isLoading.set(true);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Cargando nodos ESP32');
    expect(el.textContent).not.toContain('Aún no hay nodos registrados');
    expect((el.querySelector('.refresh-button') as HTMLButtonElement).disabled).toBe(true);
  });
});
