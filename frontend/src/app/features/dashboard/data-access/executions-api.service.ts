import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { API_CONFIG } from '../../../core/api/api.config';
import { ExecuteTestCaseRequest, TestExecutionResponse } from '../models/execution.model';

@Injectable({
  providedIn: 'root',
})
export class ExecutionsApiService {
  private readonly http = inject(HttpClient);
  private readonly config = inject(API_CONFIG);

  executeTestCase(testCaseId: string, nodeId?: string): Observable<TestExecutionResponse> {
    const body: ExecuteTestCaseRequest = nodeId ? { nodeId } : {};
    return this.http.post<TestExecutionResponse>(
      `${this.config.restBaseUrl}/test-cases/${encodeURIComponent(testCaseId)}/execute`,
      body
    );
  }
}
