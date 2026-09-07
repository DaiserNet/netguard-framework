import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { API_CONFIG } from '../../../core/api/api.config';
import { CreateTestCaseRequest, TestCaseResponseDto } from '../models/test-case.model';
import { TestCasesApiService } from './test-cases-api.service';

describe('TestCasesApiService', () => {
  let service: TestCasesApiService;
  let httpMock: HttpTestingController;

  const mockRequest: CreateTestCaseRequest = {
    auditId: 'audit-01',
    sourceNodeId: 'esp32-01',
    targetId: 'db-server',
    protocol: 'TCP',
    port: 5432,
    vector: 'CONNECTIVITY',
    expectedResult: 'BLOCKED',
  };

  const mockResponse: TestCaseResponseDto = {
    id: 'tc-uuid-1',
    auditId: 'audit-01',
    sourceNodeId: 'esp32-01',
    targetId: 'db-server',
    protocol: 'TCP',
    port: 5432,
    vector: 'CONNECTIVITY',
    expectedResult: 'BLOCKED',
    createdAt: '2026-09-06T21:30:00.000Z',
  };

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        TestCasesApiService,
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: API_CONFIG,
          useValue: {
            restBaseUrl: 'http://localhost:3000',
            wsUrl: 'ws://localhost:3000/ws',
          },
        },
      ],
    });

    service = TestBed.inject(TestCasesApiService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('should post create test case and return response', () => {
    service.createTestCase(mockRequest).subscribe((result) => {
      expect(result.id).toBe('tc-uuid-1');
      expect(result.vector).toBe('CONNECTIVITY');
      expect(result.expectedResult).toBe('BLOCKED');
      expect(result.port).toBe(5432);
    });

    const req = httpMock.expectOne('http://localhost:3000/test-cases');
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual(mockRequest);
    req.flush(mockResponse);
  });

  it('should fetch test cases by auditId', () => {
    service.getTestCases('audit-01').subscribe((cases) => {
      expect(cases.length).toBe(1);
      expect(cases[0].id).toBe('tc-uuid-1');
    });

    const req = httpMock.expectOne('http://localhost:3000/test-cases?auditId=audit-01');
    expect(req.request.method).toBe('GET');
    req.flush([mockResponse]);
  });
});
