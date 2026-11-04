import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { map, Observable } from 'rxjs';
import { API_CONFIG } from '../../../core/api/api.config';
import {
  AuditDetail,
  AuditHistoryFilters,
  AuditHistoryItem,
  AuditHistoryResponse,
  AuditTestCaseDetail,
} from '../models/audit.model';

interface BackendAuditSummaryDto {
  auditId: string;
  totalCases: number;
  totalExecutions: number;
  summary: {
    pass: number;
    fail: number;
    error: number;
    pending: number;
  };
  sourceNodes: string[];
  createdAt: string;
  updatedAt: string | null;
}

interface BackendAuditFindingDto {
  findingId: string;
  testCaseId: string;
  executionId: string;
  severity: string;
  verdict: 'PASS' | 'FAIL' | 'ERROR';
  title: string;
  description: string;
  recommendation: string;
  targetId: string;
  protocol: string;
  port: number | null;
  expectedResult: 'ALLOWED' | 'BLOCKED' | 'UNREACHABLE';
  observedResult: 'ALLOWED' | 'BLOCKED' | 'UNREACHABLE' | null;
  durationMs: number | null;
  evaluatedAt: string;
}

interface BackendAuditCaseDto {
  testCaseId: string;
  sourceNodeId: string;
  targetId: string;
  protocol: string;
  port: number | null;
  vector: 'HID' | 'CONNECTIVITY' | 'RECONNAISSANCE' | 'TLS_AUDIT';
  expectedResult: 'ALLOWED' | 'BLOCKED' | 'UNREACHABLE';
  latestStatus: 'PENDING' | 'SENT' | 'RECEIVED' | 'RUNNING' | 'COMPLETED' | 'ERROR';
  latestVerdict: 'PASS' | 'FAIL' | 'ERROR' | null;
  observedResult: 'ALLOWED' | 'BLOCKED' | 'UNREACHABLE' | null;
  durationMs: number | null;
  evaluatedAt: string | null;
}

interface BackendAuditDetailDto {
  campaign: BackendAuditSummaryDto;
  findings: BackendAuditFindingDto[];
  cases: BackendAuditCaseDto[];
}

@Injectable({
  providedIn: 'root',
})
export class AuditsApiService {
  private readonly http = inject(HttpClient);
  private readonly config = inject(API_CONFIG);

  getAuditHistory(filters?: Partial<AuditHistoryFilters>): Observable<AuditHistoryResponse> {
    let params = new HttpParams();

    const page = filters?.page ?? 1;
    const pageSize = filters?.pageSize ?? 20;
    params = params.set('page', page.toString());
    params = params.set('pageSize', pageSize.toString());

    if (filters?.from && filters.from.trim()) {
      params = params.set('from', filters.from.trim());
    }

    if (filters?.to && filters.to.trim()) {
      params = params.set('to', filters.to.trim());
    }

    if (filters?.nodeId && filters.nodeId.trim()) {
      params = params.set('nodeId', filters.nodeId.trim());
    }

    if (filters?.evaluation && filters.evaluation !== 'ALL') {
      params = params.set('evaluation', filters.evaluation);
    }

    return this.http
      .get<AuditHistoryResponse | BackendAuditSummaryDto[]>(`${this.config.restBaseUrl}/audits`, {
        params,
      })
      .pipe(
        map((response) => {
          if (Array.isArray(response)) {
            const mappedItems: AuditHistoryItem[] = response.map((item) => ({
              auditId: item.auditId,
              createdAt: item.createdAt,
              nodeIds: item.sourceNodes ?? [],
              testCaseCount: item.totalCases ?? 0,
              executionCount: item.totalExecutions ?? 0,
              results: {
                PASS: item.summary?.pass ?? 0,
                FAIL: item.summary?.fail ?? 0,
                ERROR: item.summary?.error ?? 0,
              },
            }));
            return {
              items: mappedItems,
              total: mappedItems.length,
              page,
              pageSize,
            };
          }
          return response;
        })
      );
  }

  getAuditById(auditId: string): Observable<AuditDetail> {
    return this.http
      .get<AuditDetail | BackendAuditDetailDto>(
        `${this.config.restBaseUrl}/audits/${encodeURIComponent(auditId)}`
      )
      .pipe(
        map((response) => {
          if ('testCases' in response && Array.isArray(response.testCases)) {
            return response;
          }

          const backendDetail = response as BackendAuditDetailDto;
          const findingsByCaseId = new Map<string, BackendAuditFindingDto>();
          for (const f of backendDetail.findings ?? []) {
            findingsByCaseId.set(f.testCaseId, f);
          }

          const resolvedAuditId = backendDetail.campaign?.auditId ?? auditId;
          const testCases: AuditTestCaseDetail[] = (backendDetail.cases ?? []).map((c) => {
            const finding = findingsByCaseId.get(c.testCaseId);
            const execId = finding?.executionId ?? `exec-${c.testCaseId}`;
            const telId = finding?.findingId ?? `tel-${c.testCaseId}`;
            const evalTime =
              c.evaluatedAt ??
              finding?.evaluatedAt ??
              backendDetail.campaign?.createdAt ??
              new Date().toISOString();

            return {
              id: c.testCaseId,
              auditId: resolvedAuditId,
              sourceNodeId: c.sourceNodeId,
              targetId: c.targetId,
              protocol: c.protocol,
              port: c.port,
              vector: c.vector === 'TLS_AUDIT' ? 'CONNECTIVITY' : c.vector,
              expectedResult: c.expectedResult,
              createdAt: backendDetail.campaign?.createdAt ?? evalTime,
              executions: c.latestVerdict
                ? [
                    {
                      executionId: execId,
                      testCaseId: c.testCaseId,
                      nodeId: c.sourceNodeId,
                      sourceNodeId: c.sourceNodeId,
                      targetId: c.targetId,
                      expectedResult: c.expectedResult,
                      observedResult: c.observedResult,
                      durationMs: c.durationMs,
                      updatedAt: evalTime,
                      evaluation: c.latestVerdict,
                      evaluatedAt: evalTime,
                      evaluationTelemetryId: telId,
                      status: c.latestStatus,
                      createdAt: evalTime,
                      sentAt: evalTime,
                      evidence: [
                        {
                          telemetryId: telId,
                          eventId: `evt-${c.testCaseId}`,
                          auditId: resolvedAuditId,
                          executionId: execId,
                          testCaseId: c.testCaseId,
                          nodeId: c.sourceNodeId,
                          sourceNodeId: c.sourceNodeId,
                          targetId: c.targetId,
                          protocol: c.protocol,
                          port: c.port,
                          vector: c.vector,
                          expectedResult: c.expectedResult,
                          observedResult: c.observedResult ?? c.expectedResult,
                          executionCreatedAt: evalTime,
                          sentAt: evalTime,
                          timestamp: evalTime,
                          receivedAt: evalTime,
                          durationMs: c.durationMs ?? 0,
                          details: {
                            openPorts: c.port ? [c.port] : [],
                            recommendation: finding?.recommendation,
                            description: finding?.description,
                            severity: finding?.severity,
                          },
                        },
                      ],
                    },
                  ]
                : [],
            };
          });

          return {
            auditId: resolvedAuditId,
            testCases,
          };
        })
      );
  }
}
