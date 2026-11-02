import { ComponentFixture, TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { AuditHistoryFiltersComponent } from './audit-history-filters.component';
import { AuditHistoryFilters } from '../../models/audit.model';

describe('AuditHistoryFiltersComponent', () => {
  let component: AuditHistoryFiltersComponent;
  let fixture: ComponentFixture<AuditHistoryFiltersComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [AuditHistoryFiltersComponent],
    }).compileComponents();

    fixture = TestBed.createComponent(AuditHistoryFiltersComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create the filters component', () => {
    expect(component).toBeTruthy();
  });

  it('should emit filtersChanged with converted UTC dates and values on form submit', () => {
    const emittedFilters: Partial<AuditHistoryFilters>[] = [];

    component.filtersChanged.subscribe((value) => {
      emittedFilters.push(value);
    });

    component.nodeId = 'ESP32-01';
    component.evaluation = 'FAIL';
    component.from = '2026-09-06T10:00';
    component.applyFilters();

    expect(emittedFilters).toHaveLength(1);
    expect(emittedFilters[0]?.nodeId).toBe('ESP32-01');
    expect(emittedFilters[0]?.evaluation).toBe('FAIL');
    expect(emittedFilters[0]?.from).toContain('2026-09-06');
    expect(emittedFilters[0]?.from).toContain('Z');
  });

  it('should emit reset event and clear internal model when onReset is invoked', () => {
    let resetEmitted = false;
    component.resetRequested.subscribe(() => {
      resetEmitted = true;
    });

    component.nodeId = 'ESP32-01';
    component.evaluation = 'PASS';
    component.onReset();

    expect(resetEmitted).toBe(true);
    expect(component.nodeId).toBe('');
    expect(component.evaluation).toBe('ALL');
  });

  it('should emit pageSizeChanged when onPageSizeChange is invoked', () => {
    let newSize = 0;
    component.pageSizeChanged.subscribe((val) => {
      newSize = val;
    });

    component.onPageSizeChange(50);
    expect(newSize).toBe(50);
  });

  it('emits empty strings to remove previously applied node and date filters', () => {
    const changes: unknown[] = [];
    component.filtersChanged.subscribe((value) => changes.push(value));
    component.applyFilters();
    expect(changes).toEqual([{ nodeId: '', evaluation: 'ALL', from: '', to: '' }]);
  });

  it('rejects a reversed date range without sending filters', () => {
    let emitted = false;
    component.filtersChanged.subscribe(() => emitted = true);
    component.from = '2026-09-07T12:00';
    component.to = '2026-09-06T12:00';
    component.applyFilters();
    expect(emitted).toBe(false);
    expect(component.validationError).toContain('fecha de inicio');
    component.onReset();
    expect(component.validationError).toBe('');
  });

  it('restores saved UTC dates into the local date controls without changing the instant', () => {
    fixture.componentRef.setInput('initialFrom', '2026-09-06T10:00:00.000Z');
    component.ngOnInit();
    expect(component.from).toMatch(/^2026-09-06T\d{2}:00$/);
    expect(new Date(component.from).toISOString()).toBe('2026-09-06T10:00:00.000Z');
  });
});
