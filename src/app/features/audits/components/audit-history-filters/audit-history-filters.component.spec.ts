import { ComponentFixture, TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { AuditHistoryFiltersComponent } from './audit-history-filters.component';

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
    let emittedFilters: any = null;
    component.filtersChanged.subscribe((val) => {
      emittedFilters = val;
    });

    component.nodeId = 'ESP32-01';
    component.evaluation = 'FAIL';
    component.from = '2026-09-06T10:00';
    component.applyFilters();

    expect(emittedFilters).not.toBeNull();
    expect(emittedFilters.nodeId).toBe('ESP32-01');
    expect(emittedFilters.evaluation).toBe('FAIL');
    expect(emittedFilters.from).toContain('2026-09-06');
    expect(emittedFilters.from).toContain('Z');
  });

  it('should emit reset event and clear internal model when onReset is invoked', () => {
    let resetEmitted = false;
    component.reset.subscribe(() => {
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
});
