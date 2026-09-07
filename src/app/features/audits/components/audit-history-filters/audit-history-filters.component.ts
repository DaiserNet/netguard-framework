import { ChangeDetectionStrategy, Component, input, OnInit, output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { EvaluationResult } from '../../../realtime/models/realtime-event.model';

@Component({
  selector: 'app-audit-history-filters',
  standalone: true,
  imports: [FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <form (ngSubmit)="applyFilters()" class="bg-white p-4 rounded-lg border border-slate-200 shadow-sm space-y-4">
      <div class="flex items-center justify-between border-b border-slate-100 pb-2.5">
        <h3 class="text-xs font-bold uppercase tracking-wider text-slate-700">
          Filtros de Búsqueda Histórica
        </h3>

        @if (hasActiveFilters()) {
          <button
            type="button"
            (click)="onReset()"
            class="text-xs font-semibold text-blue-600 hover:text-blue-800 underline"
            data-testid="reset-filters-btn"
          >
            Limpiar Filtros
          </button>
        }
      </div>

      <!-- Controls Grid -->
      <div class="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-5 gap-3 text-xs">
        <!-- Node ID -->
        <div>
          <label for="filter-node" class="block font-medium text-slate-600 mb-1">Nodo Origen</label>
          <input
            id="filter-node"
            type="text"
            [(ngModel)]="nodeId"
            name="nodeId"
            placeholder="ej. ESP32-01"
            class="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded font-mono text-xs focus:bg-white focus:outline-none focus:ring-1 focus:ring-blue-500"
          />
        </div>

        <!-- Evaluation -->
        <div>
          <label for="filter-eval" class="block font-medium text-slate-600 mb-1">Resultado</label>
          <select
            id="filter-eval"
            [(ngModel)]="evaluation"
            name="evaluation"
            class="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded text-xs focus:bg-white focus:outline-none"
          >
            <option value="ALL">Todos los resultados</option>
            <option value="PASS">Aprobados (PASS)</option>
            <option value="FAIL">Brechas (FAIL)</option>
            <option value="ERROR">Errores (ERROR)</option>
          </select>
        </div>

        <!-- Date From -->
        <div>
          <label for="filter-from" class="block font-medium text-slate-600 mb-1">Fecha Desde (UTC)</label>
          <input
            id="filter-from"
            type="datetime-local"
            [(ngModel)]="from"
            name="from"
            class="w-full px-2 py-1 bg-slate-50 border border-slate-300 rounded text-xs focus:bg-white focus:outline-none"
          />
        </div>

        <!-- Date To -->
        <div>
          <label for="filter-to" class="block font-medium text-slate-600 mb-1">Fecha Hasta (UTC)</label>
          <input
            id="filter-to"
            type="datetime-local"
            [(ngModel)]="to"
            name="to"
            class="w-full px-2 py-1 bg-slate-50 border border-slate-300 rounded text-xs focus:bg-white focus:outline-none"
          />
        </div>

        <!-- Page Size & Submit -->
        <div class="flex items-end gap-2">
          <div class="w-20">
            <label for="filter-pagesize" class="block font-medium text-slate-600 mb-1">Filas</label>
            <select
              id="filter-pagesize"
              [(ngModel)]="pageSize"
              (ngModelChange)="onPageSizeChange($event)"
              name="pageSize"
              class="w-full px-2 py-1.5 bg-slate-50 border border-slate-300 rounded text-xs focus:bg-white focus:outline-none"
            >
              <option [ngValue]="10">10</option>
              <option [ngValue]="20">20</option>
              <option [ngValue]="50">50</option>
              <option [ngValue]="100">100</option>
            </select>
          </div>

          <button
            type="submit"
            [disabled]="isLoading()"
            class="flex-1 py-1.5 px-3 bg-slate-900 text-white rounded font-medium hover:bg-slate-800 disabled:opacity-50 transition-colors flex items-center justify-center gap-1"
          >
            @if (isLoading()) {
              <span>...</span>
            } @else {
              <span>Filtrar</span>
            }
          </button>
        </div>
      </div>
    </form>
  `,
  styles: [
    `
      .grid {
        display: grid;
      }
      .grid-cols-1 {
        grid-template-columns: repeat(1, minmax(0, 1fr));
      }
      @media (min-width: 640px) {
        .sm\\:grid-cols-2 {
          grid-template-columns: repeat(2, minmax(0, 1fr));
        }
      }
      @media (min-width: 768px) {
        .md\\:grid-cols-5 {
          grid-template-columns: repeat(5, minmax(0, 1fr));
        }
      }
      .flex {
        display: flex;
      }
      .items-center {
        align-items: center;
      }
      .items-end {
        align-items: flex-end;
      }
      .justify-between {
        justify-content: space-between;
      }
      .justify-center {
        justify-content: center;
      }
      .gap-1 {
        gap: 0.25rem;
      }
      .gap-2 {
        gap: 0.5rem;
      }
      .gap-3 {
        gap: 0.75rem;
      }
      .p-4 {
        padding: 1rem;
      }
      .pb-2\\.5 {
        padding-bottom: 0.625rem;
      }
      .px-2 {
        padding-left: 0.5rem;
        padding-right: 0.5rem;
      }
      .py-1 {
        padding-top: 0.25rem;
        padding-bottom: 0.25rem;
      }
      .px-2\\.5 {
        padding-left: 0.625rem;
        padding-right: 0.625rem;
      }
      .py-1\\.5 {
        padding-top: 0.375rem;
        padding-bottom: 0.375rem;
      }
      .px-3 {
        padding-left: 0.75rem;
        padding-right: 0.75rem;
      }
      .space-y-4 > * + * {
        margin-top: 1rem;
      }
      .rounded {
        border-radius: 0.25rem;
      }
      .rounded-lg {
        border-radius: 0.5rem;
      }
      .border {
        border-width: 1px;
        border-style: solid;
      }
      .border-b {
        border-bottom-width: 1px;
        border-bottom-style: solid;
      }
      .border-slate-100 {
        border-color: #f1f5f9;
      }
      .border-slate-200 {
        border-color: #e2e8f0;
      }
      .border-slate-300 {
        border-color: #cbd5e1;
      }
      .bg-white {
        background-color: #ffffff;
      }
      .bg-slate-50 {
        background-color: #f8fafc;
      }
      .bg-slate-900 {
        background-color: #0f172a;
      }
      .bg-slate-800:hover {
        background-color: #1e293b;
      }
      .text-white {
        color: #ffffff;
      }
      .text-slate-700 {
        color: #334155;
      }
      .text-slate-600 {
        color: #475569;
      }
      .text-blue-600 {
        color: #2563eb;
      }
      .text-xs {
        font-size: 0.75rem;
      }
      .font-mono {
        font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      }
      .font-bold {
        font-weight: 700;
      }
      .font-semibold {
        font-weight: 600;
      }
      .font-medium {
        font-weight: 500;
      }
      .uppercase {
        text-transform: uppercase;
      }
      .tracking-wider {
        letter-spacing: 0.05em;
      }
      .w-full {
        width: 100%;
      }
      .w-20 {
        width: 5rem;
      }
      .flex-1 {
        flex: 1 1 0%;
      }
      .block {
        display: block;
      }
      .mb-1 {
        margin-bottom: 0.25rem;
      }
      .shadow-sm {
        box-shadow: 0 1px 2px 0 rgba(0, 0, 0, 0.05);
      }
    `,
  ],
})
export class AuditHistoryFiltersComponent implements OnInit {
  readonly initialFrom = input<string>('');
  readonly initialTo = input<string>('');
  readonly initialNodeId = input<string>('');
  readonly initialEvaluation = input<'ALL' | EvaluationResult>('ALL');
  readonly initialPageSize = input<number>(20);
  readonly hasActiveFilters = input<boolean>(false);
  readonly isLoading = input<boolean>(false);

  readonly filtersChanged = output<{
    from?: string;
    to?: string;
    nodeId?: string;
    evaluation?: 'ALL' | EvaluationResult;
  }>();
  readonly pageSizeChanged = output<number>();
  readonly reset = output<void>();

  nodeId = '';
  evaluation: 'ALL' | EvaluationResult = 'ALL';
  from = '';
  to = '';
  pageSize = 20;

  ngOnInit(): void {
    this.nodeId = this.initialNodeId();
    this.evaluation = this.initialEvaluation();
    this.pageSize = this.initialPageSize();
    this.from = this.initialFrom();
    this.to = this.initialTo();
  }

  applyFilters(): void {
    // Format dates to ISO UTC strings with Z if provided
    let fromUtc: string | undefined;
    let toUtc: string | undefined;

    if (this.from) {
      const d = new Date(this.from);
      if (!isNaN(d.getTime())) {
        fromUtc = d.toISOString();
      }
    }

    if (this.to) {
      const d = new Date(this.to);
      if (!isNaN(d.getTime())) {
        toUtc = d.toISOString();
      }
    }

    this.filtersChanged.emit({
      nodeId: this.nodeId.trim() || undefined,
      evaluation: this.evaluation,
      from: fromUtc,
      to: toUtc,
    });
  }

  onPageSizeChange(newSize: number): void {
    this.pageSizeChanged.emit(newSize);
  }

  onReset(): void {
    this.nodeId = '';
    this.evaluation = 'ALL';
    this.from = '';
    this.to = '';
    this.reset.emit();
  }
}
