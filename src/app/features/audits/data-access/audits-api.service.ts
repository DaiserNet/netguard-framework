import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { API_CONFIG } from '../../../core/api/api.config';
import {
  AuditDetail,
  AuditHistoryFilters,
  AuditHistoryResponse,
} from '../models/audit.model';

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

    return this.http.get<AuditHistoryResponse>(`${this.config.restBaseUrl}/audits`, {
      params,
    });
  }

  getAuditById(auditId: string): Observable<AuditDetail> {
    return this.http.get<AuditDetail>(
      `${this.config.restBaseUrl}/audits/${encodeURIComponent(auditId)}`
    );
  }
}
