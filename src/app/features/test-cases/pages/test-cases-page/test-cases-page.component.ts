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
    <div class="test-cases-page max-w-7xl mx-auto p-6 space-y-6">
      <!-- Page Header -->
      <div class="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <h1 class="text-2xl font-bold text-slate-900 tracking-tight">Definición de Casos de Prueba</h1>
          <p class="text-sm text-slate-500 mt-1">
            Configura el nodo origen, vector, objetivo y resultado esperado de la política de segmentación (HU-007)
          </p>
        </div>

        <div class="flex items-center gap-3">
          <button
            type="button"
            (click)="reload()"
            [disabled]="testCasesFacade.isLoading()"
            class="px-4 py-2 bg-slate-900 text-white rounded-md text-sm font-medium hover:bg-slate-800 transition-colors disabled:opacity-50 flex items-center gap-2"
          >
            @if (testCasesFacade.isLoading()) {
              <span class="inline-block animate-spin h-4 w-4 border-2 border-white border-t-transparent rounded-full"></span>
              <span>Cargando...</span>
            } @else {
              <span>Actualizar Casos</span>
            }
          </button>
        </div>
      </div>

      <!-- Success Notification Banner -->
      @if (testCasesFacade.successMessage(); as successMsg) {
        <div class="p-4 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-800 flex items-center justify-between shadow-sm">
          <div class="flex items-center gap-2">
            <span class="font-bold text-emerald-600">&check;</span>
            <span>{{ successMsg }}</span>
          </div>
          <button
            type="button"
            (click)="testCasesFacade.clearMessages()"
            class="text-emerald-700 hover:text-emerald-900 font-bold ml-4"
          >
            &times;
          </button>
        </div>
      }

      <!-- Error Notification Banner -->
      @if (testCasesFacade.error(); as errorMsg) {
        <div class="p-4 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800 flex items-center justify-between shadow-sm">
          <div class="flex items-center gap-2">
            <span class="font-bold text-red-600">&excl;</span>
            <span>{{ errorMsg }}</span>
          </div>
          <button
            type="button"
            (click)="testCasesFacade.clearMessages()"
            class="text-red-700 hover:text-red-900 font-bold ml-4"
          >
            &times;
          </button>
        </div>
      }

      <!-- Grid Layout: Form on Left, List on Right -->
      <div class="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <!-- Form Component -->
        <div class="lg:col-span-5">
          <app-test-case-form
            [availableNodes]="nodesFacade.nodes()"
            [isSubmitting]="testCasesFacade.isSubmitting()"
            (formSubmit)="onFormSubmit($event)"
          />
        </div>

        <!-- Defined Cases List -->
        <div class="lg:col-span-7 space-y-4">
          <div class="flex items-center justify-between pb-2 border-b border-slate-200">
            <h3 class="text-base font-bold text-slate-800">
              Casos Registrados
              <span class="ml-1 text-xs font-normal text-slate-500">({{ testCasesFacade.totalCount() }})</span>
            </h3>
            <span class="text-xs text-slate-400">Listos para ordenar ejecución (HU-008)</span>
          </div>

          <app-test-case-list [testCases]="testCasesFacade.testCases()" />
        </div>
      </div>
    </div>
  `,
  styles: [
    `
      .max-w-7xl {
        max-width: 80rem;
      }
      .mx-auto {
        margin-left: auto;
        margin-right: auto;
      }
      .p-6 {
        padding: 1.5rem;
      }
      .p-4 {
        padding: 1rem;
      }
      .pb-4 {
        padding-bottom: 1rem;
      }
      .pb-2 {
        padding-bottom: 0.5rem;
      }
      .px-4 {
        padding-left: 1rem;
        padding-right: 1rem;
      }
      .py-2 {
        padding-top: 0.5rem;
        padding-bottom: 0.5rem;
      }
      .space-y-6 > * + * {
        margin-top: 1.5rem;
      }
      .space-y-4 > * + * {
        margin-top: 1rem;
      }
      .flex {
        display: flex;
      }
      .flex-wrap {
        flex-wrap: wrap;
      }
      .items-center {
        align-items: center;
      }
      .items-start {
        align-items: flex-start;
      }
      .justify-between {
        justify-content: space-between;
      }
      .gap-2 {
        gap: 0.5rem;
      }
      .gap-3 {
        gap: 0.75rem;
      }
      .gap-4 {
        gap: 1rem;
      }
      .gap-6 {
        gap: 1.5rem;
      }
      .grid {
        display: grid;
      }
      .grid-cols-1 {
        grid-template-columns: repeat(1, minmax(0, 1fr));
      }
      @media (min-width: 1024px) {
        .lg\\:grid-cols-12 {
          grid-template-columns: repeat(12, minmax(0, 1fr));
        }
        .lg\\:col-span-5 {
          grid-column: span 5 / span 5;
        }
        .lg\\:col-span-7 {
          grid-column: span 7 / span 7;
        }
      }
      .rounded-lg {
        border-radius: 0.5rem;
      }
      .rounded-md {
        border-radius: 0.375rem;
      }
      .rounded-full {
        border-radius: 9999px;
      }
      .border {
        border-width: 1px;
        border-style: solid;
      }
      .border-b {
        border-bottom-width: 1px;
        border-bottom-style: solid;
      }
      .border-slate-200 {
        border-color: #e2e8f0;
      }
      .border-emerald-200 {
        border-color: #a7f3d0;
      }
      .border-red-200 {
        border-color: #fecaca;
      }
      .bg-white {
        background-color: #ffffff;
      }
      .bg-slate-900 {
        background-color: #0f172a;
      }
      .bg-slate-800 {
        background-color: #1e293b;
      }
      .bg-emerald-50 {
        background-color: #ecfdf5;
      }
      .bg-red-50 {
        background-color: #fef2f2;
      }
      .text-white {
        color: #ffffff;
      }
      .text-slate-900 {
        color: #0f172a;
      }
      .text-slate-800 {
        color: #1e293b;
      }
      .text-slate-500 {
        color: #64748b;
      }
      .text-slate-400 {
        color: #94a3b8;
      }
      .text-emerald-800 {
        color: #065f46;
      }
      .text-emerald-700 {
        color: #047857;
      }
      .text-emerald-600 {
        color: #059669;
      }
      .text-red-800 {
        color: #991b1b;
      }
      .text-red-700 {
        color: #b91c1c;
      }
      .text-red-600 {
        color: #dc2626;
      }
      .text-xs {
        font-size: 0.75rem;
      }
      .text-sm {
        font-size: 0.875rem;
      }
      .text-base {
        font-size: 1rem;
      }
      .text-2xl {
        font-size: 1.5rem;
      }
      .font-bold {
        font-weight: 700;
      }
      .font-medium {
        font-weight: 500;
      }
      .font-normal {
        font-weight: 400;
      }
      .tracking-tight {
        letter-spacing: -0.025em;
      }
      .ml-1 {
        margin-left: 0.25rem;
      }
      .ml-4 {
        margin-left: 1rem;
      }
      .shadow-sm {
        box-shadow: 0 1px 2px 0 rgba(0, 0, 0, 0.05);
      }
      @keyframes spin {
        from {
          transform: rotate(0deg);
        }
        to {
          transform: rotate(360deg);
        }
      }
      .animate-spin {
        animation: spin 1s linear infinite;
      }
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
