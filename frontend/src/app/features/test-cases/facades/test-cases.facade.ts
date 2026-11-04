import { HttpErrorResponse } from '@angular/common/http';
import { computed, inject, Injectable, OnDestroy, signal } from '@angular/core';
import { catchError, Observable, Subscription, tap, throwError } from 'rxjs';
import { TestCasesApiService } from '../data-access/test-cases-api.service';
import { CreateTestCaseRequest, TestCase } from '../models/test-case.model';

const TEST_CASES_STORAGE_KEY = 'netguard_test_cases_catalog_v1';

@Injectable({
  providedIn: 'root',
})
export class TestCasesFacade implements OnDestroy {
  private readonly testCasesApi = inject(TestCasesApiService);
  private readonly subscriptions = new Subscription();

  // State Signals
  private readonly testCasesState = signal<TestCase[]>([]);
  private readonly isSubmittingState = signal<boolean>(false);
  private readonly isLoadingState = signal<boolean>(false);
  private readonly errorState = signal<string | null>(null);
  private readonly successMessageState = signal<string | null>(null);

  // Public Readonly Signals
  readonly testCases = this.testCasesState.asReadonly();
  readonly isSubmitting = this.isSubmittingState.asReadonly();
  readonly isLoading = this.isLoadingState.asReadonly();
  readonly error = this.errorState.asReadonly();
  readonly successMessage = this.successMessageState.asReadonly();

  // Computed Derived Signals
  readonly totalCount = computed(() => this.testCasesState().length);

  readonly connectivityCases = computed(() =>
    this.testCasesState().filter((c) => c.vector === 'CONNECTIVITY')
  );

  readonly reconnaissanceCases = computed(() =>
    this.testCasesState().filter((c) => c.vector === 'RECONNAISSANCE')
  );

  readonly hidCases = computed(() =>
    this.testCasesState().filter((c) => c.vector === 'HID')
  );

  loadTestCases(auditId?: string): void {
    this.isLoadingState.set(true);
    this.errorState.set(null);

    this.subscriptions.add(
      this.testCasesApi.getTestCases(auditId).subscribe({
        next: (cases) => {
          if (cases.length > 0) {
            this.testCasesState.set(cases);
            this.persistTestCases(cases);
          } else if (!auditId) {
            // Preserve persisted/in-memory catalog when GET /test-cases without auditId returns []
            const persisted = this.readPersistedTestCases();
            const current = this.testCasesState();
            const merged = current.length > 0 ? current : persisted;
            this.testCasesState.set(merged);
          } else {
            this.testCasesState.set([]);
          }
          this.isLoadingState.set(false);
        },
        error: (err) => {
          const message = this.extractErrorMessage(err, 'Error al cargar los casos de prueba');
          this.errorState.set(message);
          this.isLoadingState.set(false);
        },
      })
    );
  }

  createTestCase(request: CreateTestCaseRequest): Observable<TestCase> {
    this.isSubmittingState.set(true);
    this.errorState.set(null);
    this.successMessageState.set(null);

    return this.testCasesApi.createTestCase(request).pipe(
      tap((created) => {
        this.testCasesState.update((current) => {
          const next = [created, ...current.filter((item) => item.id !== created.id)];
          this.persistTestCases(next);
          return next;
        });
        this.isSubmittingState.set(false);
        this.successMessageState.set(`Caso de prueba definido exitosamente (ID: ${created.id})`);
      }),
      catchError((err) => {
        const message = this.extractErrorMessage(err, 'Error al crear el caso de prueba');
        this.errorState.set(message);
        this.isSubmittingState.set(false);
        return throwError(() => new Error(message));
      })
    );
  }

  clearMessages(): void {
    this.errorState.set(null);
    this.successMessageState.set(null);
  }

  private persistTestCases(cases: TestCase[]): void {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(TEST_CASES_STORAGE_KEY, JSON.stringify(cases));
      }
    } catch {
      // Ignore storage quota or SSR errors
    }
  }

  private readPersistedTestCases(): TestCase[] {
    try {
      if (typeof localStorage === 'undefined') return [];
      const raw = localStorage.getItem(TEST_CASES_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as TestCase[]) : [];
    } catch {
      return [];
    }
  }

  private extractErrorMessage(err: unknown, fallback: string): string {
    if (err instanceof HttpErrorResponse) {
      if (err.error?.message) {
        return Array.isArray(err.error.message)
          ? err.error.message.join(', ')
          : String(err.error.message);
      }
      if (err.status === 404) {
        return 'El nodo, objetivo o auditoría especificado no existe en el sistema.';
      }
      if (err.status === 400) {
        return 'Parámetros del caso de prueba no válidos o incompatibles.';
      }
    }
    if (err instanceof Error) {
      return err.message;
    }
    return fallback;
  }

  ngOnDestroy(): void {
    this.subscriptions.unsubscribe();
  }
}
