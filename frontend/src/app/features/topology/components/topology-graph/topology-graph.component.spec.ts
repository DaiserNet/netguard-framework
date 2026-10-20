import { Component, signal } from '@angular/core';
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
      status: 'ACTIVE',
      ip: '192.168.10.2',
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
});
