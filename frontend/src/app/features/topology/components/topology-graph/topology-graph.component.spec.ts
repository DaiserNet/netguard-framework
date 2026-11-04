import { Component, signal, viewChild } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuditPath, TopologyEdge, TopologyNode } from '../../models/topology.model';
import { TopologyGraphComponent } from './topology-graph.component';

@Component({
  standalone: true,
  imports: [TopologyGraphComponent],
  template: `
    <app-topology-graph
      [nodes]="nodes()"
      [edges]="edges()"
      [selectedElementId]="selectedElementId()"
      [auditPath]="auditPath()"
      (elementSelected)="onElementSelected($event)"
    />
  `,
})
class TestHostComponent {
  readonly graphComponent = viewChild.required(TopologyGraphComponent);

  readonly nodes = signal<TopologyNode[]>([
    {
      id: 'SEGMENT:vlan-users',
      resourceId: 'vlan-users',
      kind: 'SEGMENT',
      label: 'VLAN Users',
      type: 'INTERNAL',
      segmentId: null,
      status: null,
    },
    {
      id: 'ESP32:esp32-01',
      resourceId: 'esp32-01',
      kind: 'ESP32',
      label: 'esp32-01',
      type: 'ESP32',
      segmentId: 'SEGMENT:vlan-users',
      logicalSegment: 'vlan-users',
      status: 'ACTIVE',
      ip: '192.168.10.2',
    },
    {
      id: 'ASSET:srv-db',
      resourceId: 'srv-db',
      kind: 'ASSET',
      label: 'Database Server',
      type: 'DATABASE',
      segmentId: 'vlan-users',
      status: null,
      ip: '192.168.10.10',
    },
  ]);

  readonly edges = signal<TopologyEdge[]>([]);
  readonly selectedElementId = signal<string | null>(null);
  readonly auditPath = signal<AuditPath | null>(null);
  readonly onElementSelected = vi.fn();
}

describe('TopologyGraphComponent', () => {
  let fixture: ComponentFixture<TestHostComponent>;
  let host: TestHostComponent;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [TestHostComponent],
    }).compileComponents();

    fixture = TestBed.createComponent(TestHostComponent);
    host = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create graph component and render container and controls', () => {
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('[title="Ajustar vista completa"]')).not.toBeNull();
    expect(el.querySelector('[title="Acercar"]')).not.toBeNull();
    expect(el.querySelector('[title="Alejar"]')).not.toBeNull();
  });

  it('groups ESP32 and ASSET nodes inside their logical segment compound parent (HU-006 Criterio 2)', () => {
    const cy = host.graphComponent().getCytoscapeInstance();
    expect(cy).not.toBeNull();

    const espNode = cy!.getElementById('ESP32:esp32-01');
    const assetNode = cy!.getElementById('ASSET:srv-db');
    expect(espNode.data('parent')).toBe('SEGMENT:vlan-users');
    expect(assetNode.data('parent')).toBe('SEGMENT:vlan-users');
  });

  it('updates ESP32 node status dynamically in Cytoscape when signal changes (HU-006 Criterio 3)', () => {
    const cy = host.graphComponent().getCytoscapeInstance();
    expect(cy!.getElementById('ESP32:esp32-01').data('status')).toBe('ACTIVE');

    host.nodes.update((current) =>
      current.map((n) =>
        n.id === 'ESP32:esp32-01' ? { ...n, status: 'EXECUTING' } : n
      )
    );
    fixture.detectChanges();

    expect(cy!.getElementById('ESP32:esp32-01').data('status')).toBe('EXECUTING');
  });

  it('selects elements with colon IDs safely via getElementById without selector errors', () => {
    const cy = host.graphComponent().getCytoscapeInstance();
    host.selectedElementId.set('ESP32:esp32-01');
    fixture.detectChanges();

    expect(cy!.getElementById('ESP32:esp32-01').selected()).toBe(true);

    host.selectedElementId.set(null);
    fixture.detectChanges();

    expect(cy!.getElementById('ESP32:esp32-01').selected()).toBe(false);
  });
});
