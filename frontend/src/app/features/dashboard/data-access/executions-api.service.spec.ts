import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { API_CONFIG } from '../../../core/api/api.config';
import { TestExecutionResponse } from '../models/execution.model';
import { ExecutionsApiService } from './executions-api.service';

describe('ExecutionsApiService', () => {
  let service: ExecutionsApiService;
  let httpMock: HttpTestingController;

  const mockResponse: TestExecutionResponse = {
    executionId: 'exec-123',
    testCaseId: 'tc-456',
    nodeId: 'esp32-01',
    status: 'SENT',
    createdAt: '2026-09-06T21:45:00.000Z',
    sentAt: '2026-09-06T21:45:01.000Z',
  };

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        ExecutionsApiService,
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

    service = TestBed.inject(ExecutionsApiService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('should call POST /test-cases/:id/execute and return TestExecutionResponse', () => {
    service.executeTestCase('tc-456', 'esp32-01').subscribe((response) => {
      expect(response.executionId).toBe('exec-123');
      expect(response.status).toBe('SENT');
      expect(response.nodeId).toBe('esp32-01');
    });

    const req = httpMock.expectOne('http://localhost:3000/test-cases/tc-456/execute');
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ nodeId: 'esp32-01' });
    req.flush(mockResponse);
  });
});
