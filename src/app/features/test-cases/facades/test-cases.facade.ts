import { HttpErrorResponse } from '@angular/common/http';
import { computed, inject, Injectable, OnDestroy, signal } from '@angular/core';
import { catchError, Observable, Subscription, tap, throwError } from 'rxjs';
import { TestCasesApiService } from '../data-access/test-cases-api.service';
import { CreateTestCaseRequest, TestCase } from '../models/test-case.model';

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
          this.testCasesState.set(cases);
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
        this.testCasesState.update((current) => [created, ...current]);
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
