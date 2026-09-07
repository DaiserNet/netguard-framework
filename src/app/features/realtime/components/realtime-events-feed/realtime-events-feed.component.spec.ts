import { ComponentFixture, TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { RealtimeAuditRecord } from '../../models/realtime-event.model';
import { RealtimeEventsFacade } from '../../facades/realtime-events.facade';
import { RealtimeEventsFeedComponent } from './realtime-events-feed.component';

describe('RealtimeEventsFeedComponent', () => {
  let component: RealtimeEventsFeedComponent;
  let fixture: ComponentFixture<RealtimeEventsFeedComponent>;
  let facade: RealtimeEventsFacade;

  const sampleRecords: RealtimeAuditRecord[] = [
    {
      executionId: 'exec-1',
      auditId: 'audit-100',
      testCaseId: 'tc-ping-01',
      nodeId: 'ESP32-NODE-01',
      sourceNodeId: 'ESP32-NODE-01',
      targetId: 'ASSET-WEB-01',
      expectedResult: 'ALLOWED',
      observedResult: 'ALLOWED',
      executionStatus: 'COMPLETED',
      evaluation: 'PASS',
      timestamp: new Date().toISOString(),
    },
    {
      executionId: 'exec-2',
      auditId: 'audit-100',
      testCaseId: 'tc-seg-02',
      nodeId: 'ESP32-NODE-02',
      sourceNodeId: 'ESP32-NODE-02',
      targetId: 'ASSET-DB-01',
      expectedResult: 'BLOCKED',
      observedResult: 'ALLOWED',
      executionStatus: 'COMPLETED',
      evaluation: 'FAIL',
      timestamp: new Date().toISOString(),
    },
    {
      executionId: 'exec-3',
      auditId: 'audit-200',
      testCaseId: 'tc-seg-03',
      nodeId: 'ESP32-NODE-01',
      sourceNodeId: 'ESP32-NODE-01',
      targetId: 'ASSET-MGMT-01',
      expectedResult: 'BLOCKED',
      observedResult: null,
      executionStatus: 'ERROR',
      evaluation: 'ERROR',
      timestamp: new Date().toISOString(),
    },
  ];

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [RealtimeEventsFeedComponent],
    }).compileComponents();

    facade = TestBed.inject(RealtimeEventsFacade);
    facade.clearRecords();
    facade.clearFilters();

    fixture = TestBed.createComponent(RealtimeEventsFeedComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should render empty state when there are no events', () => {
    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Esperando telemetría en tiempo real...');

    const totalEl = el.querySelector('[data-testid="total-count"]');
    expect(totalEl?.textContent?.trim()).toBe('0');
  });

  it('should render KPI counters accurately when records are added', () => {
    sampleRecords.forEach((r) => facade.addManualRecord(r));
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('[data-testid="total-count"]')?.textContent?.trim()).toBe('3');
    expect(el.querySelector('[data-testid="pass-count"]')?.textContent?.trim()).toBe('1');
    expect(el.querySelector('[data-testid="fail-count"]')?.textContent?.trim()).toBe('1');
    expect(el.querySelector('[data-testid="error-count"]')?.textContent?.trim()).toBe('1');
  });

  it('should render event cards for each record', () => {
    sampleRecords.forEach((r) => facade.addManualRecord(r));
    fixture.detectChanges();

    const cards = fixture.nativeElement.querySelectorAll('app-realtime-event-card');
    expect(cards.length).toBe(3);
  });

  it('should filter by evaluation result when filter pill is clicked', () => {
    sampleRecords.forEach((r) => facade.addManualRecord(r));
    fixture.detectChanges();

    facade.setEvaluationFilter('FAIL');
    fixture.detectChanges();

    const cards = fixture.nativeElement.querySelectorAll('app-realtime-event-card');
    expect(cards.length).toBe(1);
    expect(cards[0].textContent).toContain('tc-seg-02');
  });

  it('should reset filters when reset button is invoked', () => {
    sampleRecords.forEach((r) => facade.addManualRecord(r));
    component.onSearchChange('audit-100');
    facade.setEvaluationFilter('PASS');
    fixture.detectChanges();

    expect(facade.filterAuditId()).toBe('audit-100');
    expect(facade.filterEvaluation()).toBe('PASS');

    component.resetFilters();
    fixture.detectChanges();

    expect(facade.filterAuditId()).toBe('');
    expect(facade.filterEvaluation()).toBe('ALL');
    expect(component.searchQuery).toBe('');
  });
});
