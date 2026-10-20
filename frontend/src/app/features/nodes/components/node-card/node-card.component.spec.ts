import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Esp32Node } from '../../models/node.model';
import { NodeCardComponent } from './node-card.component';

@Component({
  standalone: true,
  imports: [NodeCardComponent],
  template: `
    <app-node-card
      [node]="node()"
      [isSelected]="isSelected()"
      (selectNode)="onNodeSelected($event)"
    />
  `,
})
class TestHostComponent {
  readonly node = signal<Esp32Node>({
    nodeId: 'esp32-01',
    firmwareVersion: '1.2.0',
    ip: '192.168.1.100',
    logicalSegment: 'VLAN_USERS',
    status: 'ACTIVE',
    lastActivityAt: new Date(Date.now() - 30 * 1000).toISOString(),
    errorReason: null,
    registeredAt: new Date().toISOString(),
  });
  readonly isSelected = signal(false);
  readonly onNodeSelected = vi.fn();
}

describe('NodeCardComponent', () => {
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

  it('should render node identification, IP and logical segment', () => {
    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('esp32-01');
    expect(el.textContent).toContain('v1.2.0');
    expect(el.textContent).toContain('192.168.1.100');
    expect(el.textContent).toContain('VLAN_USERS');
    expect(el.textContent).toContain('ACTIVE');
    expect(el.textContent).toContain('hace 30s');
  });

  it('should not display error-box if errorReason is null or status is ACTIVE', () => {
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.error-box')).toBeNull();
  });

  it('should display error-box when status is ERROR with errorReason', () => {
    hostComponent.node.set({
      ...hostComponent.node(),
      status: 'ERROR',
      errorReason: 'Heartbeat timeout exceeded',
    });
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const errorBox = el.querySelector('.error-box');
    expect(errorBox).not.toBeNull();
    expect(errorBox?.textContent).toContain('Heartbeat timeout exceeded');
  });

  it('should emit selectNode when card is clicked', () => {
    const card = fixture.nativeElement.querySelector('.node-card') as HTMLElement;
    card.click();

    expect(hostComponent.onNodeSelected).toHaveBeenCalledWith('esp32-01');
  });

  it('should apply selected class when isSelected is true', () => {
    hostComponent.isSelected.set(true);
    fixture.detectChanges();

    const card = fixture.nativeElement.querySelector('.node-card') as HTMLElement;
    expect(card.classList.contains('selected')).toBe(true);
  });
});
