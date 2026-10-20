import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { API_CONFIG } from '../../../core/api/api.config';
import {
  CreateTestCaseRequest,
  TestCase,
  TestCaseResponseDto,
} from '../models/test-case.model';

@Injectable({
  providedIn: 'root',
})
export class TestCasesApiService {
  private readonly http = inject(HttpClient);
  private readonly config = inject(API_CONFIG);

  createTestCase(request: CreateTestCaseRequest): Observable<TestCase> {
    return this.http.post<TestCaseResponseDto>(
      `${this.config.restBaseUrl}/test-cases`,
      request
    );
  }

  getTestCaseById(id: string): Observable<TestCase> {
    return this.http.get<TestCaseResponseDto>(
      `${this.config.restBaseUrl}/test-cases/${encodeURIComponent(id)}`
    );
  }

  getTestCases(auditId?: string): Observable<TestCase[]> {
    const url = auditId
      ? `${this.config.restBaseUrl}/test-cases?auditId=${encodeURIComponent(auditId)}`
      : `${this.config.restBaseUrl}/test-cases`;
    return this.http.get<TestCaseResponseDto[]>(url);
  }
}
