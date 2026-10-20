import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuditsApiService } from '../data-access/audits-api.service';
import { AuditDetail, AuditHistoryResponse } from '../models/audit.model';
import { AuditsFacade } from './audits.facade';

describe('AuditsFacade', () => {
  let facade: AuditsFacade;
  let mockApiService: {
    getAuditHistory: ReturnType<typeof vi.fn>;
    getAuditById: ReturnType<typeof vi.fn>;
  };

  const sampleHistoryResponse: AuditHistoryResponse = {
    items: [
      {
        auditId: 'audit-001',
        createdAt: '2026-09-06T10:00:00.000Z',
        nodeIds: ['esp32-01'],
        testCaseCount: 2,
        executionCount: 2,
        results: { PASS: 1, FAIL: 1, ERROR: 0 },
      },
      {
        auditId: 'audit-002',
        createdAt: '2026-09-06T09:00:00.000Z',
        nodeIds: ['esp32-02'],
        testCaseCount: 1,
        executionCount: 1,
        results: { PASS: 1, FAIL: 0, ERROR: 0 },
      },
    ],
    total: 25,
    page: 1,
    pageSize: 20,
  };

  const sampleDetail: AuditDetail = {
    auditId: 'audit-001',
    testCases: [],
  };

  beforeEach(() => {
    mockApiService = {
      getAuditHistory: vi.fn().mockReturnValue(of(sampleHistoryResponse)),
      getAuditById: vi.fn().mockReturnValue(of(sampleDetail)),
    };

    TestBed.configureTestingModule({
      providers: [
        AuditsFacade,
        { provide: AuditsApiService, useValue: mockApiService },
      ],
    });

    facade = TestBed.inject(AuditsFacade);
  });

  it('should initialize with default states and computed values', () => {
    expect(facade.historyItems()).toEqual([]);
    expect(facade.total()).toBe(0);
    expect(facade.page()).toBe(1);
    expect(facade.pageSize()).toBe(20);
    expect(facade.totalPages()).toBe(1);
    expect(facade.hasActiveFilters()).toBe(false);
  });

  it('removes cleared fields when filters are applied again', () => {
    facade.setFilters({ nodeId: 'esp32-01', from: '2026-09-06T12:00:00Z', to: '2026-09-07T12:00:00Z' });
    facade.setFilters({ nodeId: '', from: '', to: '', evaluation: 'ALL' });
    expect(facade.hasActiveFilters()).toBe(false);
    expect(mockApiService.getAuditHistory).toHaveBeenLastCalledWith({
      page: 1, pageSize: 20, nodeId: undefined, from: undefined, to: undefined, evaluation: undefined,
    });
  });

  it('should load history and update signals', () => {
    facade.loadHistory();

    expect(mockApiService.getAuditHistory).toHaveBeenCalledWith({
      page: 1,
      pageSize: 20,
      from: undefined,
      to: undefined,
      nodeId: undefined,
      evaluation: undefined,
    });
    expect(facade.historyItems().length).toBe(2);
    expect(facade.total()).toBe(25);
    expect(facade.totalPages()).toBe(2);
    expect(facade.hasNextPage()).toBe(true);
    expect(facade.hasPreviousPage()).toBe(false);
  });

  it('should apply filters and reset page to 1', () => {
    facade.setFilters({
      nodeId: 'esp32-01',
      evaluation: 'FAIL',
    });

    expect(facade.filterNodeId()).toBe('esp32-01');
    expect(facade.filterEvaluation()).toBe('FAIL');
    expect(facade.page()).toBe(1);
    expect(facade.hasActiveFilters()).toBe(true);
    expect(mockApiService.getAuditHistory).toHaveBeenCalled();
  });

  it('should change page within valid bounds', () => {
    facade.loadHistory(); // total 25, pageSize 20 => 2 pages
    facade.changePage(2);

    expect(facade.page()).toBe(2);
    expect(facade.hasPreviousPage()).toBe(true);
    expect(facade.hasNextPage()).toBe(false);

    // Out of bounds page should be ignored
    facade.changePage(3);
    expect(facade.page()).toBe(2);
  });

  it('should change page size and reset page to 1', () => {
    facade.changePage(2);
    facade.changePageSize(50);

    expect(facade.pageSize()).toBe(50);
    expect(facade.page()).toBe(1);
  });

  it('should reset filters cleanly', () => {
    facade.setFilters({ nodeId: 'esp32-01', evaluation: 'PASS' });
    expect(facade.hasActiveFilters()).toBe(true);

    facade.resetFilters();
    expect(facade.filterNodeId()).toBe('');
    expect(facade.filterEvaluation()).toBe('ALL');
    expect(facade.hasActiveFilters()).toBe(false);
    expect(facade.page()).toBe(1);
  });

  it('should select audit and clear selected audit', () => {
    facade.selectAudit('audit-001');

    expect(mockApiService.getAuditById).toHaveBeenCalledWith('audit-001');
    expect(facade.selectedAudit()).toEqual(sampleDetail);

    facade.clearSelectedAudit();
    expect(facade.selectedAudit()).toBeNull();
  });

  it('should handle API errors gracefully', () => {
    mockApiService.getAuditHistory.mockReturnValue(
      throwError(() => ({ error: { message: 'Database failure' } }))
    );

    facade.loadHistory();
    expect(facade.error()).toBe('Database failure');
    expect(facade.isLoadingHistory()).toBe(false);
  });
});
