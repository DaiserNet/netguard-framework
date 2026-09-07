import { ChangeDetectionStrategy, Component, inject, OnInit } from '@angular/core';
import { NodesFacade } from '../../../nodes/facades/nodes.facade';
import { TestCaseFormComponent } from '../../components/test-case-form/test-case-form.component';
import { TestCaseListComponent } from '../../components/test-case-list/test-case-list.component';
import { TestCasesFacade } from '../../facades/test-cases.facade';
import { CreateTestCaseRequest } from '../../models/test-case.model';

@Component({
  selector: 'app-test-cases-page',
  standalone: true,
  imports: [TestCaseFormComponent, TestCaseListComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="test-cases-page">
      <!-- Page Header -->
      <div class="page-header">
        <div class="title-group">
          <div class="badge-row">
            <span class="page-badge">Control de Casos</span>
            <span class="badge-hu">HU-007</span>
          </div>
          <h1 class="page-title">Definición de Casos de Prueba</h1>
          <p class="page-subtitle">
            Configura el nodo origen, vector, objetivo y resultado esperado de la política de segmentación
          </p>
        </div>

        <div class="header-actions">
          <button
            type="button"
            (click)="reload()"
            [disabled]="testCasesFacade.isLoading()"
            class="reload-btn"
          >
            @if (testCasesFacade.isLoading()) {
              <span class="spinner animate-spin"></span>
              <span>Actualizando...</span>
            } @else {
              <svg class="btn-icon" viewBox="0 0 20 20" fill="currentColor">
                <path fill-rule="evenodd" d="M4 2a1 1 0 011 1v2.101a7.002 7.002 0 0111.601 2.566 1 1 0 11-1.885.666A5.002 5.002 0 005.999 7H9a1 1 0 010 2H4a1 1 0 01-1-1V3a1 1 0 011-1zm.008 9.057a1 1 0 011.276.61A5.002 5.002 0 0014.001 13H11a1 1 0 110-2h5a1 1 0 011 1v5a1 1 0 11-2 0v-2.101a7.002 7.002 0 01-11.601-2.566 1 1 0 01.61-1.276z" clip-rule="evenodd"/>
              </svg>
              <span>Actualizar Casos</span>
            }
          </button>
        </div>
      </div>

      <!-- Success Notification Banner -->
      @if (testCasesFacade.successMessage(); as successMsg) {
        <div class="alert-banner alert-success" role="alert">
          <div class="alert-content">
            <svg class="alert-icon" viewBox="0 0 20 20" fill="currentColor">
              <path fill-rule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clip-rule="evenodd"/>
            </svg>
            <span>{{ successMsg }}</span>
          </div>
          <button
            type="button"
            (click)="testCasesFacade.clearMessages()"
            class="dismiss-btn"
            title="Cerrar notificación"
          >
            &times;
          </button>
        </div>
      }

      <!-- Error Notification Banner -->
      @if (testCasesFacade.error(); as errorMsg) {
        <div class="alert-banner alert-error" role="alert">
          <div class="alert-content">
            <svg class="alert-icon" viewBox="0 0 20 20" fill="currentColor">
              <path fill-rule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7 4a1 1 0 11-2 0 1 1 0 012 0zm-1-9a1 1 0 00-1 1v4a1 1 0 102 0V6a1 1 0 00-1-1z" clip-rule="evenodd"/>
            </svg>
            <span>{{ errorMsg }}</span>
          </div>
          <button
            type="button"
            (click)="testCasesFacade.clearMessages()"
            class="dismiss-btn"
            title="Cerrar notificación"
          >
            &times;
          </button>
        </div>
      }

      <!-- Main Columns Layout: Form (Left) & List (Right) -->
      <div class="layout-grid">
        <!-- Form Component -->
        <div class="form-column">
          <app-test-case-form
            [availableNodes]="nodesFacade.nodes()"
            [isSubmitting]="testCasesFacade.isSubmitting()"
            (formSubmit)="onFormSubmit($event)"
          />
        </div>

        <!-- Defined Cases List -->
        <div class="list-column">
          <div class="section-header">
            <div class="section-title-wrap">
              <h3 class="section-title">
                Casos Registrados
                <span class="count-badge">({{ testCasesFacade.totalCount() }})</span>
              </h3>
            </div>
            <span class="section-subtext">Listos para ordenar ejecución (HU-008)</span>
          </div>

          <app-test-case-list [testCases]="testCasesFacade.testCases()" />
        </div>
      </div>
    </div>
  `,
  styles: [
    `
      .test-cases-page {
        font-family: inherit;
        max-width: 80rem;
        margin: 0 auto;
        padding: 1.5rem;
        display: flex;
        flex-direction: column;
        gap: 1.5rem;
      }
      .page-header {
        display: flex;
        flex-wrap: wrap;
        align-items: flex-start;
        justify-content: space-between;
        gap: 1rem;
        padding-bottom: 1.25rem;
        border-bottom: 1px solid #e2e8f0;
      }
      .title-group {
        display: flex;
        flex-direction: column;
        gap: 0.35rem;
      }
      .badge-row {
        display: flex;
        align-items: center;
        gap: 0.5rem;
      }
      .page-badge {
        font-size: 0.6875rem;
        font-weight: 700;
        text-transform: uppercase;
        color: #2563eb;
        background: #eff6ff;
        border: 1px solid #dbeafe;
        padding: 0.15rem 0.5rem;
        border-radius: 9999px;
      }
      .badge-hu {
        font-size: 0.6875rem;
        font-weight: 600;
        color: #64748b;
        background: #f1f5f9;
        padding: 0.15rem 0.45rem;
        border-radius: 0.25rem;
      }
      .page-title {
        margin: 0;
        font-size: 1.5rem;
        font-weight: 800;
        color: #0f172a;
        letter-spacing: -0.025em;
      }
      .page-subtitle {
        margin: 0;
        font-size: 0.8125rem;
        color: #64748b;
        line-height: 1.4;
      }
      .header-actions {
        display: flex;
        align-items: center;
        gap: 0.75rem;
      }
      .reload-btn {
        display: inline-flex;
        align-items: center;
        gap: 0.5rem;
        padding: 0.55rem 1rem;
        font-size: 0.8125rem;
        font-weight: 600;
        color: #ffffff;
        background: #0f172a;
        border: 1px solid #334155;
        border-radius: 0.5rem;
        cursor: pointer;
        transition: all 0.2s ease;
        &:hover:not(:disabled) {
          background: #1e293b;
          border-color: #475569;
        }
        &:disabled { opacity: 0.5; cursor: not-allowed; }
      }
      .btn-icon { width: 0.9375rem; height: 0.9375rem; }
      .spinner {
        width: 0.875rem;
        height: 0.875rem;
        border: 2px solid #ffffff;
        border-top-color: transparent;
        border-radius: 50%;
      }
      .alert-banner {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 0.75rem 1rem;
        border-radius: 0.5rem;
        font-size: 0.8125rem;
        box-shadow: 0 1px 2px rgba(0, 0, 0, 0.04);
      }
      .alert-content {
        display: flex;
        align-items: center;
        gap: 0.5rem;
      }
      .alert-icon {
        width: 1.125rem;
        height: 1.125rem;
        flex-shrink: 0;
      }
      .alert-success {
        background: #ecfdf5;
        border: 1px solid #a7f3d0;
        color: #065f46;
        .alert-icon { color: #059669; }
      }
      .alert-error {
        background: #fef2f2;
        border: 1px solid #fecaca;
        color: #991b1b;
        .alert-icon { color: #dc2626; }
      }
      .dismiss-btn {
        background: none;
        border: none;
        font-size: 1.125rem;
        font-weight: 700;
        color: inherit;
        opacity: 0.7;
        cursor: pointer;
        &:hover { opacity: 1; }
      }
      .layout-grid {
        display: grid;
        grid-template-columns: repeat(1, minmax(0, 1fr));
        gap: 1.5rem;
        align-items: flex-start;
        @media (min-width: 1024px) {
          grid-template-columns: 5fr 7fr;
        }
      }
      .form-column, .list-column {
        display: flex;
        flex-direction: column;
        gap: 1rem;
      }
      .section-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding-bottom: 0.625rem;
        border-bottom: 1px solid #e2e8f0;
      }
      .section-title {
        margin: 0;
        font-size: 1rem;
        font-weight: 700;
        color: #1e293b;
        display: inline-flex;
        align-items: center;
        gap: 0.35rem;
      }
      .count-badge {
        font-size: 0.8125rem;
        font-weight: 600;
        color: #64748b;
      }
      .section-subtext {
        font-size: 0.75rem;
        color: #94a3b8;
      }
      .animate-spin { animation: spin 0.8s linear infinite; }
      @keyframes spin { to { transform: rotate(360deg); } }
    `,
  ],
})
export class TestCasesPageComponent implements OnInit {
  readonly testCasesFacade = inject(TestCasesFacade);
  readonly nodesFacade = inject(NodesFacade);

  ngOnInit(): void {
    this.reload();
  }

  reload(): void {
    this.nodesFacade.loadNodes();
    this.testCasesFacade.loadTestCases();
  }

  onFormSubmit(request: CreateTestCaseRequest): void {
    this.testCasesFacade.createTestCase(request).subscribe();
  }
}
