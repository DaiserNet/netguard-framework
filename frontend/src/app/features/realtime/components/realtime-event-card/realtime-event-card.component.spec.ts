import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { RealtimeAuditRecord } from '../../models/realtime-event.model';
import { RealtimeEventCardComponent } from './realtime-event-card.component';

@Component({
  standalone: true,
  imports: [RealtimeEventCardComponent],
  template: `<app-realtime-event-card [record]="record()" />`,
})
class TestHostComponent {
  readonly record = signal<RealtimeAuditRecord>({
    executionId: 'exec-101',
    auditId: 'audit-alpha',
    testCaseId: 'tc-seg-01',
    nodeId: 'ESP32-NODE-01',
    sourceNodeId: 'ESP32-NODE-01',
    targetId: 'ASSET-DB-02',
    expectedResult: 'BLOCKED',
    observedResult: 'ALLOWED',
    executionStatus: 'COMPLETED',
    evaluation: 'FAIL',
    timestamp: new Date().toISOString(),
  });
}

describe('RealtimeEventCardComponent', () => {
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

  it('should render the event card with source and target ids', () => {
    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('ESP32-NODE-01');
    expect(el.textContent).toContain('ASSET-DB-02');
    expect(el.textContent).toContain('Audit: audit-alpha');
    expect(el.textContent).toContain('TC: tc-seg-01');
  });

  it('should render expected and observed results comparison', () => {
    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('BLOCKED');
    expect(el.textContent).toContain('ALLOWED');
  });

  it('should render security discrepancy alert when evaluation is FAIL', () => {
    const el = fixture.nativeElement as HTMLElement;
    const alertBanner = el.querySelector('.border-rose-200');
    expect(alertBanner).not.toBeNull();
    expect(alertBanner?.textContent).toContain('Discrepancia detectada');

    const card = el.querySelector('article');
    expect(card?.classList.contains('card-fail')).toBe(true);
  });

  it('should update appearance when evaluation is PASS', () => {
    hostComponent.record.set({
      ...hostComponent.record(),
      observedResult: 'BLOCKED',
      evaluation: 'PASS',
    });
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const alertBanner = el.querySelector('.border-rose-200');
    expect(alertBanner).toBeNull();

    const card = el.querySelector('article');
    expect(card?.classList.contains('card-pass')).toBe(true);
    expect(el.textContent).toContain('PASS');
  });
});
