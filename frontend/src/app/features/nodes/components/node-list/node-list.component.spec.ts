import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Esp32Node } from '../../models/node.model';
import { NodeListComponent } from './node-list.component';

@Component({
  standalone: true,
  imports: [NodeListComponent],
  template: `
    <app-node-list
      [nodes]="nodes"
      [selectedNodeId]="selectedNodeId"
      (selectNode)="onNodeSelected($event)"
    />
  `,
})
class TestHostComponent {
  nodes: Esp32Node[] = [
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
      status: 'INACTIVE',
      lastActivityAt: new Date().toISOString(),
      errorReason: null,
      registeredAt: new Date().toISOString(),
    },
    {
      nodeId: 'esp32-03',
      firmwareVersion: '1.0.0',
      ip: '192.168.30.2',
      logicalSegment: 'VLAN_DB',
      status: 'ERROR',
      errorReason: 'Connection refused',
      lastActivityAt: new Date().toISOString(),
      registeredAt: new Date().toISOString(),
    },
  ];
  selectedNodeId: string | null = null;
  onNodeSelected = vi.fn();
}

describe('NodeListComponent', () => {
  let fixture: ComponentFixture<TestHostComponent>;
  let hostComponent: TestHostComponent;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [TestHostComponent],
    }).compileComponents();

    fixture = TestBed.createComponent(TestHostComponent);
    hostComponent = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should render all 3 nodes by default', () => {
    const cards = fixture.nativeElement.querySelectorAll('app-node-card');
    expect(cards.length).toBe(3);
  });

  it('should filter nodes by status when filter button is clicked', () => {
    const listComponent = fixture.debugElement.children[0].componentInstance as NodeListComponent;
    listComponent.selectedFilter.set('ACTIVE');
    fixture.detectChanges();

    const cards = fixture.nativeElement.querySelectorAll('app-node-card');
    expect(cards.length).toBe(1);
    expect(fixture.nativeElement.textContent).toContain('esp32-01');
    expect(fixture.nativeElement.textContent).not.toContain('esp32-02');
  });

  it('should filter nodes by search text', () => {
    const listComponent = fixture.debugElement.children[0].componentInstance as NodeListComponent;
    listComponent.searchTerm.set('VLAN_DB');
    fixture.detectChanges();

    const cards = fixture.nativeElement.querySelectorAll('app-node-card');
    expect(cards.length).toBe(1);
    expect(fixture.nativeElement.textContent).toContain('esp32-03');
  });

  it('should display empty message if no nodes match filter', () => {
    const listComponent = fixture.debugElement.children[0].componentInstance as NodeListComponent;
    listComponent.searchTerm.set('nonexistent-node');
    fixture.detectChanges();

    const cards = fixture.nativeElement.querySelectorAll('app-node-card');
    expect(cards.length).toBe(0);
    expect(fixture.nativeElement.textContent).toContain(
      'No se encontraron nodos ESP32 con los criterios seleccionados.'
    );
  });

  it('restores all nodes when resetting both search and status filters', () => {
    const listComponent = fixture.debugElement.children[0].componentInstance as NodeListComponent;
    listComponent.searchTerm.set('VLAN_DB');
    listComponent.selectedFilter.set('ACTIVE');
    fixture.detectChanges();
    const button = Array.from(fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>).find(el => el.textContent?.includes('Restablecer filtros'))!;
    button.click();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('app-node-card').length).toBe(3);
    expect(listComponent.searchTerm()).toBe('');
    expect(listComponent.selectedFilter()).toBe('ALL');
  });

  it('distinguishes an unregistered inventory from an unmatched search', () => {
    hostComponent.nodes = [];
    fixture.changeDetectorRef.markForCheck();
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Aún no hay nodos registrados');
    expect(fixture.nativeElement.textContent).not.toContain('Sin resultados');
  });
});
