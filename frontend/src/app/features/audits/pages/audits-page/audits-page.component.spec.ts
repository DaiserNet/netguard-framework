import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuditsFacade } from '../../facades/audits.facade';
import { AuditDetail, AuditHistoryItem } from '../../models/audit.model';
import { EvaluationResult } from '../../../realtime/models/realtime-event.model';
import { AuditsPageComponent } from './audits-page.component';

describe('AuditsPageComponent', () => {

  let fixture: ComponentFixture<AuditsPageComponent>;

  const mockItem: AuditHistoryItem = {
    auditId: 'audit-test-01',
    createdAt: '2026-09-06T10:00:00.000Z',
    nodeIds: ['esp32-01'],
    testCaseCount: 2,
    executionCount: 2,
    results: { PASS: 2, FAIL: 0, ERROR: 0 },
  };

  const mockDetail: AuditDetail = {
    auditId: 'audit-test-01',
    testCases: [],
  };

  let mockFacade: {
    loadHistory: ReturnType<typeof vi.fn>;
    setFilters: ReturnType<typeof vi.fn>;
    changePage: ReturnType<typeof vi.fn>;
    changePageSize: ReturnType<typeof vi.fn>;
    resetFilters: ReturnType<typeof vi.fn>;
    selectAudit: ReturnType<typeof vi.fn>;
    clearSelectedAudit: ReturnType<typeof vi.fn>;
    historyItems: ReturnType<typeof signal<AuditHistoryItem[]>>;
    total: ReturnType<typeof signal<number>>;
    page: ReturnType<typeof signal<number>>;
    pageSize: ReturnType<typeof signal<number>>;
    totalPages: ReturnType<typeof signal<number>>;
    hasNextPage: ReturnType<typeof signal<boolean>>;
    hasPreviousPage: ReturnType<typeof signal<boolean>>;
    hasActiveFilters: ReturnType<typeof signal<boolean>>;
    selectedAudit: ReturnType<typeof signal<AuditDetail | null>>;
    isLoadingHistory: ReturnType<typeof signal<boolean>>;
    isLoadingDetail: ReturnType<typeof signal<boolean>>;
    error: ReturnType<typeof signal<string | null>>;
    filterFrom: ReturnType<typeof signal<string>>;
    filterTo: ReturnType<typeof signal<string>>;
    filterNodeId: ReturnType<typeof signal<string>>;
    filterEvaluation: ReturnType<typeof signal<'ALL' | EvaluationResult>>;
  };

  beforeEach(async () => {
    mockFacade = {
      loadHistory: vi.fn(),
      setFilters: vi.fn(),
      changePage: vi.fn(),
      changePageSize: vi.fn(),
      resetFilters: vi.fn(),
      selectAudit: vi.fn(),
      clearSelectedAudit: vi.fn(),
      historyItems: signal([mockItem]),
      total: signal(1),
      page: signal(1),
      pageSize: signal(20),
      totalPages: signal(1),
      hasNextPage: signal(false),
      hasPreviousPage: signal(false),
      hasActiveFilters: signal(false),
      selectedAudit: signal<AuditDetail | null>(null),
      isLoadingHistory: signal(false),
      isLoadingDetail: signal(false),
      error: signal<string | null>(null),
      filterFrom: signal(''),
      filterTo: signal(''),
      filterNodeId: signal(''),
      filterEvaluation: signal<'ALL' | EvaluationResult>('ALL'),
    };

    await TestBed.configureTestingModule({
      imports: [AuditsPageComponent],
      providers: [{ provide: AuditsFacade, useValue: mockFacade }],
    }).compileComponents();

    fixture = TestBed.createComponent(AuditsPageComponent);

    fixture.detectChanges();
  });

  it('should call loadHistory on init', () => {
    expect(mockFacade.loadHistory).toHaveBeenCalled();
  });

  it('should render page title and history table', () => {
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('h1')?.textContent).toBe('Historial de auditorías');
    expect(el.querySelector('app-audit-history-table')).not.toBeNull();
  });

  it('should conditionally render audit-detail-view when an audit is selected', () => {
    expect(fixture.nativeElement.querySelector('app-audit-detail-view')).toBeNull();

    mockFacade.selectedAudit.set(mockDetail);
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('app-audit-detail-view')).not.toBeNull();
  });

  it('should display error banner when error signal has value', () => {
    mockFacade.error.set('Error de conexión con el backend');
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Error de conexión con el backend');
  });
});
