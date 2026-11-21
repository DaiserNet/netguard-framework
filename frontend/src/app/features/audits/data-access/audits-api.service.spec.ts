import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { API_CONFIG } from '../../../core/api/api.config';
import { AuditDetail, AuditHistoryResponse } from '../models/audit.model';
import { AuditsApiService } from './audits-api.service';

describe('AuditsApiService', () => {
  let service: AuditsApiService;
  let httpMock: HttpTestingController;

  const mockHistoryResponse: AuditHistoryResponse = {
    items: [
      {
        auditId: 'audit-001',
        createdAt: '2026-09-06T10:00:00.000Z',
        nodeIds: ['esp32-01', 'esp32-02'],
        testCaseCount: 3,
        executionCount: 3,
        results: {
          PASS: 2,
          FAIL: 1,
          ERROR: 0,
        },
      },
    ],
    total: 1,
    page: 1,
    pageSize: 20,
  };

  const mockAuditDetail: AuditDetail = {
    auditId: 'audit-001',
    testCases: [
      {
        id: 'tc-1',
        auditId: 'audit-001',
        sourceNodeId: 'esp32-01',
        targetId: 'db-server',
        protocol: 'TCP',
        port: 5432,
        vector: 'CONNECTIVITY',
        expectedResult: 'BLOCKED',
        createdAt: '2026-09-06T10:00:00.000Z',
        executions: [
          {
            executionId: 'exec-1',
            testCaseId: 'tc-1',
            nodeId: 'esp32-01',
            sourceNodeId: 'esp32-01',
            targetId: 'db-server',
            expectedResult: 'BLOCKED',
            observedResult: 'ALLOWED',
            durationMs: 42,
            updatedAt: '2026-09-06T10:00:05.000Z',
            evaluation: 'FAIL',
            evaluatedAt: '2026-09-06T10:00:05.000Z',
            evaluationTelemetryId: 'telem-1',
            status: 'COMPLETED',
            createdAt: '2026-09-06T10:00:01.000Z',
            sentAt: '2026-09-06T10:00:02.000Z',
            evidence: [],
          },
        ],
      },
    ],
  };

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        AuditsApiService,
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

    service = TestBed.inject(AuditsApiService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
    TestBed.resetTestingModule();
  });

  it('should call GET /audits with default pagination params', () => {
    service.getAuditHistory().subscribe((response) => {
      expect(response).toEqual(mockHistoryResponse);
    });

    const req = httpMock.expectOne((r) => r.url === 'http://localhost:3000/audits' && r.params.get('page') === '1' && r.params.get('pageSize') === '20');
    expect(req.request.method).toBe('GET');
    req.flush(mockHistoryResponse);
  });

  it('should call GET /audits with custom filters and params', () => {
    service
      .getAuditHistory({
        from: '2026-09-01T00:00:00Z',
        to: '2026-09-06T23:59:59.999Z',
        nodeId: 'esp32-01',
        evaluation: 'FAIL',
        page: 2,
        pageSize: 10,
      })
      .subscribe((response) => {
        expect(response.total).toBe(1);
      });

    const req = httpMock.expectOne(
      (r) =>
        r.url === 'http://localhost:3000/audits' &&
        r.params.get('page') === '2' &&
        r.params.get('pageSize') === '10' &&
        r.params.get('from') === '2026-09-01T00:00:00Z' &&
        r.params.get('to') === '2026-09-06T23:59:59.999Z' &&
        r.params.get('nodeId') === 'esp32-01' &&
        r.params.get('evaluation') === 'FAIL'
    );
    expect(req.request.method).toBe('GET');
    req.flush(mockHistoryResponse);
  });

  it('should call GET /audits/:auditId and return AuditDetail', () => {
    service.getAuditById('audit-001').subscribe((detail) => {
      expect(detail.auditId).toBe('audit-001');
      expect(detail.testCases.length).toBe(1);
    });

    const req = httpMock.expectOne('http://localhost:3000/audits/audit-001');
    expect(req.request.method).toBe('GET');
    req.flush(mockAuditDetail);
  });
  it('conserva los IDs reales y no inventa telemetría en latestExecution', () => {
    service.getAuditById('edge-audit').subscribe(detail => {
      const c = detail.testCases[0];
      expect(c.id).toBe('case-real');
      expect(c.vector).toBe('DNS_CHECK');
      expect(c.executions[0]).toMatchObject({ executionId: 'execution-real', evaluation: null, observedResult: null, status: 'RUNNING', evidence: [], dnsDetails: null });
    });
    httpMock.expectOne('http://localhost:3000/audits/edge-audit').flush({ campaign: { auditId: 'edge-audit', createdAt: '2026-11-20T10:00:00Z' }, cases: [{ id: 'case-real', sourceNodeId: 'edge-01', targetId: 'dns-lab', protocol: 'DNS', port: 53, vector: 'DNS_CHECK', expectedResult: 'ALLOWED', latestExecution: { executionId: 'execution-real', status: 'RUNNING', evaluation: null, observedResult: null, evaluatedAt: null, durationMs: null, dnsDetails: null, pcapEvidences: [] } }] });
  });
  it('pagina localmente el arreglo de campañas devuelto por el backend', () => {
    service.getAuditHistory({ page: 2, pageSize: 1 }).subscribe(result => {
      expect(result.total).toBe(2); expect(result.items.map(x => x.auditId)).toEqual(['second']);
    });
    httpMock.expectOne(r => r.url === 'http://localhost:3000/audits').flush(['first','second'].map(auditId => ({ auditId, totalCases: 1, totalExecutions: 1, sourceNodes: ['edge-01'], summary: { pass: 1, fail: 0, error: 0, pending: 0 }, createdAt: '2026-11-20T10:00:00Z' })));
  });

});
