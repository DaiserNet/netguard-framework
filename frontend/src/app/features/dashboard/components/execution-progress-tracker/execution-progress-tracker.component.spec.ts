import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { ExecutionStatus, ExecutionTimelineStep } from '../../models/execution.model';
import { ExecutionProgressTrackerComponent } from './execution-progress-tracker.component';

@Component({
  standalone: true,
  imports: [ExecutionProgressTrackerComponent],
  template: `
    <app-execution-progress-tracker
      [timeline]="timeline()"
      [currentStatus]="currentStatus()"
    />
  `,
})
class TestHostComponent {
  readonly currentStatus = signal<ExecutionStatus | null>('RUNNING');
  readonly timeline = signal<ExecutionTimelineStep[]>([
    {
      status: 'SENT',
      label: 'SENT',
      description: 'Orden enviada',
      isCurrent: false,
      isCompleted: true,
      isFailed: false,
      timestamp: '2026-09-06T21:45:00.000Z',
    },
    {
      status: 'RECEIVED',
      label: 'RECEIVED',
      description: 'Recibido por nodo',
      isCurrent: false,
      isCompleted: true,
      isFailed: false,
      timestamp: '2026-09-06T21:45:02.000Z',
    },
    {
      status: 'RUNNING',
      label: 'RUNNING',
      description: 'Prueba en curso',
      isCurrent: true,
      isCompleted: false,
      isFailed: false,
      timestamp: '2026-09-06T21:45:04.000Z',
    },
    {
      status: 'COMPLETED',
      label: 'COMPLETED',
      description: 'Telemetría generada',
      isCurrent: false,
      isCompleted: false,
      isFailed: false,
    },
  ]);
}

describe('ExecutionProgressTrackerComponent', () => {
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

  it('should render all 4 lifecycle steps', () => {
    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('SENT');
    expect(el.textContent).toContain('RECEIVED');
    expect(el.textContent).toContain('RUNNING');
    expect(el.textContent).toContain('COMPLETED');
  });

  it('should highlight RUNNING as current step and SENT as completed', () => {
    const el = fixture.nativeElement as HTMLElement;
    const completedSteps = el.querySelectorAll('.step-completed');
    const currentSteps = el.querySelectorAll('.step-current');

    expect(completedSteps.length).toBe(2); // SENT and RECEIVED
    expect(currentSteps.length).toBe(1); // RUNNING
  });

  it('should display status badge with current status', () => {
    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Estado: RUNNING');
  });
});
