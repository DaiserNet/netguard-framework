import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { NodeStatus } from '../../models/node.model';
import { NodeStatusBadgeComponent } from './node-status-badge.component';

@Component({
  standalone: true,
  imports: [NodeStatusBadgeComponent],
  template: `<app-node-status-badge [status]="status()" />`,
})
class TestHostComponent {
  readonly status = signal<NodeStatus>('ACTIVE');
}

describe('NodeStatusBadgeComponent', () => {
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

  it('should render ACTIVE status with active classes', () => {
    const el = fixture.nativeElement.querySelector('span[data-status]');
    expect(el.textContent.trim()).toBe('ACTIVE');
    expect(el.classList.contains('badge-active')).toBe(true);
  });

  it('should update classes when status changes to EXECUTING', () => {
    hostComponent.status.set('EXECUTING');
    fixture.detectChanges();

    const el = fixture.nativeElement.querySelector('span[data-status]');
    expect(el.textContent.trim()).toBe('EXECUTING');
    expect(el.classList.contains('badge-executing')).toBe(true);
  });

  it('should render INACTIVE status with inactive classes', () => {
    hostComponent.status.set('INACTIVE');
    fixture.detectChanges();

    const el = fixture.nativeElement.querySelector('span[data-status]');
    expect(el.textContent.trim()).toBe('INACTIVE');
    expect(el.classList.contains('badge-inactive')).toBe(true);
  });

  it('should render ERROR status with error classes', () => {
    hostComponent.status.set('ERROR');
    fixture.detectChanges();

    const el = fixture.nativeElement.querySelector('span[data-status]');
    expect(el.textContent.trim()).toBe('ERROR');
    expect(el.classList.contains('badge-error')).toBe(true);
  });
});
