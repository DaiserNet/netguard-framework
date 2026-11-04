import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TestCasesApiService } from '../data-access/test-cases-api.service';
import { CreateTestCaseRequest, TestCase } from '../models/test-case.model';
import { TestCasesFacade } from './test-cases.facade';

describe('TestCasesFacade', () => {
  let facade: TestCasesFacade;
  let mockApi: {
    createTestCase: ReturnType<typeof vi.fn>;
    getTestCases: ReturnType<typeof vi.fn>;
    getTestCaseById: ReturnType<typeof vi.fn>;
  };

  const sampleCase: TestCase = {
    id: 'tc-1',
    auditId: 'audit-01',
    sourceNodeId: 'esp32-01',
    targetId: 'db-server',
    protocol: 'TCP',
    port: 5432,
    vector: 'CONNECTIVITY',
    expectedResult: 'BLOCKED',
    createdAt: '2026-09-06T21:00:00.000Z',
  };

  const sampleRequest: CreateTestCaseRequest = {
    auditId: 'audit-01',
    sourceNodeId: 'esp32-01',
    targetId: 'db-server',
    protocol: 'TCP',
    port: 5432,
    vector: 'CONNECTIVITY',
    expectedResult: 'BLOCKED',
  };

  beforeEach(() => {
    try {
      localStorage.removeItem('netguard_test_cases_catalog_v1');
    } catch {
      // Ignore if localStorage is unavailable
    }

    mockApi = {
      createTestCase: vi.fn().mockReturnValue(of(sampleCase)),
      getTestCases: vi.fn().mockReturnValue(of([sampleCase])),
      getTestCaseById: vi.fn(),
    };

    TestBed.configureTestingModule({
      providers: [
        TestCasesFacade,
        { provide: TestCasesApiService, useValue: mockApi },
      ],
    });

    facade = TestBed.inject(TestCasesFacade);
  });

  it('should initialize with default empty state', () => {
    expect(facade.testCases()).toEqual([]);
    expect(facade.isLoading()).toBe(false);
    expect(facade.isSubmitting()).toBe(false);
    expect(facade.error()).toBeNull();
    expect(facade.successMessage()).toBeNull();
    expect(facade.totalCount()).toBe(0);
  });

  it('should load test cases and update state and computed vectors', () => {
    facade.loadTestCases('audit-01');

    expect(mockApi.getTestCases).toHaveBeenCalledWith('audit-01');
    expect(facade.testCases().length).toBe(1);
    expect(facade.totalCount()).toBe(1);
    expect(facade.connectivityCases().length).toBe(1);
    expect(facade.reconnaissanceCases().length).toBe(0);
  });

  it('should create test case, prepend to list and set successMessage', () => {
    facade.createTestCase(sampleRequest).subscribe((created) => {
      expect(created.id).toBe('tc-1');
    });

    expect(mockApi.createTestCase).toHaveBeenCalledWith(sampleRequest);
    expect(facade.testCases().length).toBe(1);
    expect(facade.testCases()[0].id).toBe('tc-1');
    expect(facade.isSubmitting()).toBe(false);
    expect(facade.successMessage()).toContain('Caso de prueba definido exitosamente');
    expect(facade.error()).toBeNull();
  });

  it('preserves persisted test cases when loadTestCases() without auditId returns empty array (NE-53 / HU-013)', () => {
    facade.createTestCase(sampleRequest).subscribe();
    expect(facade.testCases().length).toBe(1);

    mockApi.getTestCases.mockReturnValue(of([]));
    facade.loadTestCases();

    expect(facade.testCases().length).toBe(1);
    expect(facade.testCases()[0].id).toBe('tc-1');
  });

  it('should handle error when creation fails', () => {
    mockApi.createTestCase.mockReturnValue(
      throwError(() => new Error('Node not found'))
    );

    facade.createTestCase(sampleRequest).subscribe({
      error: (err) => {
        expect(err.message).toBe('Node not found');
      },
    });

    expect(facade.isSubmitting()).toBe(false);
    expect(facade.error()).toBe('Node not found');
    expect(facade.successMessage()).toBeNull();
  });
});
