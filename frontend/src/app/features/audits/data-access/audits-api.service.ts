import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { map, Observable } from 'rxjs';
import { API_CONFIG } from '../../../core/api/api.config';
import {
  AuditDetail,
  AuditHistoryFilters,
  AuditHistoryResponse,
  AuditExecutionDetail,
} from '../models/audit.model';
import { ExpectedResult } from '../../test-cases/models/test-case.model';
import { ExecutionStatus } from '../../dashboard/models/execution.model';
import { PcapEvidence } from '../../edge/edge-api.service';
interface Summary {
  auditId: string;
  totalCases: number;
  totalExecutions: number;
  summary: { pass: number; fail: number; error: number; pending: number };
  sourceNodes: string[];
  createdAt: string;
}
interface CaseDto {
  id: string;
  sourceNodeId: string;
  targetId: string;
  protocol: string;
  port: number | null;
  vector: string;
  expectedResult: ExpectedResult;
  latestExecution: {
    executionId: string;
    nodeId?: string;
    status: ExecutionStatus;
    evaluation: 'PASS' | 'FAIL' | 'ERROR' | null;
    observedResult: ExpectedResult | null;
    evaluatedAt: string | null;
    durationMs: number | null;
    diagnostic?: string | null;
    forensicNote?: string | null;
    portObservations?: unknown[];
    dnsDetails?: unknown;
    tlsDetails?: unknown;
    pcapEvidences?: PcapEvidence[];
  } | null;
}
interface DetailDto {
  campaign: Summary;
  cases: CaseDto[];
}
@Injectable({ providedIn: 'root' })
export class AuditsApiService {
  private readonly http = inject(HttpClient);
  private readonly config = inject(API_CONFIG);
  getAuditHistory(filters?: Partial<AuditHistoryFilters>): Observable<AuditHistoryResponse> {
    const page = filters?.page ?? 1;
    const pageSize = filters?.pageSize ?? 20;
    let params = new HttpParams().set('page', page).set('pageSize', pageSize);
    for (const key of ['from', 'to', 'nodeId', 'evaluation'] as const) {
      const value = filters?.[key]?.trim();
      if (value && value !== 'ALL') params = params.set(key, value);
    }
    return this.http
      .get<AuditHistoryResponse | Summary[]>(`${this.config.restBaseUrl}/audits`, { params })
      .pipe(
        map((response) => {
          if (!Array.isArray(response)) return response;
          // The server returns all matching campaigns, so pagination belongs here.
          const items = response.map((item) => ({
            auditId: item.auditId,
            createdAt: item.createdAt,
            nodeIds: item.sourceNodes ?? [],
            testCaseCount: item.totalCases,
            executionCount: item.totalExecutions,
            results: {
              PASS: item.summary.pass,
              FAIL: item.summary.fail,
              ERROR: item.summary.error,
            },
          }));
          return {
            items: items.slice((page - 1) * pageSize, page * pageSize),
            total: items.length,
            page,
            pageSize,
          };
        }),
      );
  }
  getAuditById(auditId: string): Observable<AuditDetail> {
    return this.http
      .get<AuditDetail | DetailDto>(
        `${this.config.restBaseUrl}/audits/${encodeURIComponent(auditId)}`,
      )
      .pipe(
        map((response) => {
          if ('testCases' in response) return response;
          const id = response.campaign.auditId;
          return {
            auditId: id,
            testCases: response.cases.map((c) => {
              const latest = c.latestExecution;
              const executions: AuditExecutionDetail[] = latest
                ? [
                    {
                      ...latest,
                      testCaseId: c.id,
                      sourceNodeId: c.sourceNodeId,
                      nodeId: latest.nodeId ?? c.sourceNodeId,
                      targetId: c.targetId,
                      expectedResult: c.expectedResult,
                      updatedAt: latest.evaluatedAt ?? '',
                      createdAt: '',
                      sentAt: null,
                      evaluationTelemetryId: null,
                      evidence: [],
                    },
                  ]
                : [];
              return { ...c, auditId: id, createdAt: response.campaign.createdAt, executions };
            }),
          };
        }),
      );
  }
}
