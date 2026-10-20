import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { AuditHistoryItem } from '../../models/audit.model';
import { AuditHistoryTableComponent } from './audit-history-table.component';

@Component({
  standalone: true,
  imports: [AuditHistoryTableComponent],
  template: `
    <app-audit-history-table
      [items]="items()"
      [selectedAuditId]="selectedAuditId()"
      [currentPage]="currentPage()"
      [totalPages]="totalPages()"
      [totalItems]="totalItems()"
      [hasNextPage]="hasNextPage()"
      [hasPreviousPage]="hasPreviousPage()"
      (selectAudit)="selectedAudit = $event"
      (pageChange)="newPage = $event"
    />
  `,
})
class TestHostComponent {
  readonly items = signal<AuditHistoryItem[]>([
    {
      auditId: 'audit-alpha',
      createdAt: '2026-09-06T12:00:00.000Z',
      nodeIds: ['esp32-01', 'esp32-02'],
      testCaseCount: 4,
      executionCount: 4,
      results: { PASS: 3, FAIL: 1, ERROR: 0 },
    },
  ]);
  readonly selectedAuditId = signal<string | null>(null);
  readonly currentPage = signal<number>(1);
  readonly totalPages = signal<number>(3);
  readonly totalItems = signal<number>(25);
  readonly hasNextPage = signal<boolean>(true);
  readonly hasPreviousPage = signal<boolean>(false);

  selectedAudit: string | null = null;
  newPage: number | null = null;
}

describe('AuditHistoryTableComponent', () => {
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

  it('should render audit items, dates, and node badges', () => {
    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('audit-alpha');
    expect(el.textContent).toContain('esp32-01');
    expect(el.textContent).toContain('esp32-02');
    expect(el.textContent).toContain('4 casos');
    expect(el.textContent).toContain('PASS: 3');
    expect(el.textContent).toContain('FAIL: 1');
  });

  it('should emit selectAudit when Ver Detalle button is clicked', () => {
    const btn = fixture.nativeElement.querySelector(
      '[data-testid="view-btn-audit-alpha"]'
    ) as HTMLButtonElement;
    expect(btn).not.toBeNull();

    btn.click();
    expect(hostComponent.selectedAudit).toBe('audit-alpha');
  });

  it('should emit pageChange when pagination button is clicked', () => {
    const nextBtn = fixture.nativeElement.querySelector(
      '[data-testid="next-page-btn"]'
    ) as HTMLButtonElement;
    expect(nextBtn.disabled).toBe(false);

    nextBtn.click();
    expect(hostComponent.newPage).toBe(2);
  });

  it('should render empty state message when items list is empty', () => {
    hostComponent.items.set([]);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('No se encontraron auditorías registradas');
  });
});
