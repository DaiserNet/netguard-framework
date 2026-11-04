import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TopologyNode } from '../../models/topology.model';
import { TopologyDetailsPanelComponent } from './topology-details-panel.component';

@Component({
  standalone: true,
  imports: [TopologyDetailsPanelComponent],
  template: `
    <app-topology-details-panel
      [element]="element()"
      (closeRequested)="onClose()"
      (setAsOrigin)="onSetOrigin($event)"
      (setAsTarget)="onSetTarget($event)"
    />
  `,
})
class TestHostComponent {
  readonly element = signal<TopologyNode | null>(null);
  readonly onClose = vi.fn();
  readonly onSetOrigin = vi.fn();
  readonly onSetTarget = vi.fn();
}

describe('TopologyDetailsPanelComponent', () => {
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

  it('should not render panel content when element is null', () => {
    expect(fixture.nativeElement.querySelector('.details-panel')).toBeNull();
  });

  it('should render ESP32 details and emit setAsOrigin when button is clicked', () => {
    host.element.set({
      id: 'ESP32:esp32-01',
      resourceId: 'esp32-01',
      kind: 'ESP32',
      label: 'esp32-01',
      type: 'ESP32',
      segmentId: 'SEGMENT:vlan-users',
      status: 'ACTIVE',
      ip: '192.168.10.2',
    });
    fixture.detectChanges();

    const panel = fixture.nativeElement.querySelector('.details-panel');
    expect(panel).not.toBeNull();
    expect(panel?.textContent).toContain('esp32-01');
    expect(panel?.textContent).toContain('192.168.10.2');
    expect(panel?.textContent).toContain('ACTIVE');

    const allButtons = Array.from(
      fixture.nativeElement.querySelectorAll('button')
    ) as HTMLButtonElement[];
    const fixOriginBtn = allButtons.find((b) =>
      b.textContent?.includes('Fijar como Origen')
    );
    expect(fixOriginBtn).toBeTruthy();
    fixOriginBtn?.click();

    expect(host.onSetOrigin).toHaveBeenCalledWith('esp32-01');
  });

  it('should render ASSET details and emit setAsTarget when button is clicked', () => {
    host.element.set({
      id: 'ASSET:db-server',
      resourceId: 'db-server',
      kind: 'ASSET',
      label: 'Database Server',
      type: 'DATABASE',
      segmentId: 'SEGMENT:vlan-db',
      status: null,
      ip: '192.168.30.10',
    });
    fixture.detectChanges();

    const allButtons = Array.from(
      fixture.nativeElement.querySelectorAll('button')
    ) as HTMLButtonElement[];
    const fixTargetBtn = allButtons.find((b) =>
      b.textContent?.includes('Fijar como Destino')
    );
    expect(fixTargetBtn).toBeTruthy();
    fixTargetBtn?.click();

    expect(host.onSetTarget).toHaveBeenCalledWith('db-server');
  });
});
