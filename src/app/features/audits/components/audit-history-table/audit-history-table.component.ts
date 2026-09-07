import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { DatePipe } from '@angular/common';
import { TimeAgoPipe } from '../../../../shared/pipes/time-ago.pipe';
import { AuditHistoryItem } from '../../models/audit.model';

@Component({
  selector: 'app-audit-history-table',
  standalone: true,
  imports: [DatePipe, TimeAgoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="bg-white rounded-lg border border-slate-200 shadow-sm overflow-hidden flex flex-col">
      <!-- Table Header Bar -->
      <div class="p-4 border-b border-slate-200 flex items-center justify-between gap-3 bg-slate-50">
        <div>
          <h3 class="text-sm font-bold text-slate-800">Registro Histórico de Auditorías</h3>
          <p class="text-[11px] text-slate-500">Mostrando {{ items().length }} de {{ totalItems() }} auditorías registradas</p>
        </div>

        @if (isLoading()) {
          <span class="text-xs font-medium text-slate-500 animate-pulse">Cargando datos...</span>
        }
      </div>

      <!-- Responsive Table Container -->
      <div class="overflow-x-auto flex-1">
        <table class="w-full text-left border-collapse text-xs">
          <thead>
            <tr class="bg-slate-100 text-slate-600 font-semibold uppercase tracking-wider text-[10px] border-b border-slate-200">
              <th class="p-3">ID Auditoría</th>
              <th class="p-3">Fecha de Inicio</th>
              <th class="p-3">Nodos Físicos</th>
              <th class="p-3">Casos / Ejecuciones</th>
              <th class="p-3">Resultados de Evaluación</th>
              <th class="p-3 text-right">Acción</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-100">
            @for (item of items(); track item.auditId) {
              <tr
                class="hover:bg-slate-50/80 transition-colors"
                [class.bg-blue-50]="selectedAuditId() === item.auditId"
                [attr.data-audit-id]="item.auditId"
              >
                <!-- Audit ID -->
                <td class="p-3 font-mono font-bold text-slate-900">
                  {{ item.auditId }}
                </td>

                <!-- Date -->
                <td class="p-3">
                  <div class="font-medium text-slate-800">
                    {{ item.createdAt | date: 'dd/MM/yyyy HH:mm:ss' }}
                  </div>
                  <div class="text-[11px] text-slate-400">
                    {{ item.createdAt | timeAgo }}
                  </div>
                </td>

                <!-- Node IDs -->
                <td class="p-3">
                  <div class="flex flex-wrap gap-1">
                    @for (nodeId of item.nodeIds; track nodeId) {
                      <span class="font-mono text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200">
                        {{ nodeId }}
                      </span>
                    } @empty {
                      <span class="text-slate-400 italic text-[11px]">-</span>
                    }
                  </div>
                </td>

                <!-- Test Cases & Executions -->
                <td class="p-3 font-mono">
                  <span class="font-bold text-slate-800">{{ item.testCaseCount }}</span> casos &bull;
                  <span class="text-slate-600">{{ item.executionCount }}</span> ejec.
                </td>

                <!-- Results Chips -->
                <td class="p-3">
                  <div class="flex items-center gap-1.5 flex-wrap">
                    <!-- PASS -->
                    <span
                      class="px-2 py-0.5 rounded text-[11px] font-bold border"
                      [class.bg-emerald-50]="item.results.PASS > 0"
                      [class.text-emerald-700]="item.results.PASS > 0"
                      [class.border-emerald-200]="item.results.PASS > 0"
                      [class.bg-slate-50]="item.results.PASS === 0"
                      [class.text-slate-400]="item.results.PASS === 0"
                      [class.border-slate-200]="item.results.PASS === 0"
                    >
                      ✓ PASS: {{ item.results.PASS }}
                    </span>

                    <!-- FAIL -->
                    <span
                      class="px-2 py-0.5 rounded text-[11px] font-bold border"
                      [class.bg-rose-50]="item.results.FAIL > 0"
                      [class.text-rose-700]="item.results.FAIL > 0"
                      [class.border-rose-300]="item.results.FAIL > 0"
                      [class.bg-slate-50]="item.results.FAIL === 0"
                      [class.text-slate-400]="item.results.FAIL === 0"
                      [class.border-slate-200]="item.results.FAIL === 0"
                    >
                      ✗ FAIL: {{ item.results.FAIL }}
                    </span>

                    <!-- ERROR -->
                    <span
                      class="px-2 py-0.5 rounded text-[11px] font-bold border"
                      [class.bg-amber-50]="item.results.ERROR > 0"
                      [class.text-amber-800]="item.results.ERROR > 0"
                      [class.border-amber-300]="item.results.ERROR > 0"
                      [class.bg-slate-50]="item.results.ERROR === 0"
                      [class.text-slate-400]="item.results.ERROR === 0"
                      [class.border-slate-200]="item.results.ERROR === 0"
                    >
                      ⚠ ERROR: {{ item.results.ERROR }}
                    </span>
                  </div>
                </td>

                <!-- Actions -->
                <td class="p-3 text-right">
                  <button
                    type="button"
                    (click)="onSelect(item.auditId)"
                    class="px-3 py-1 bg-slate-900 hover:bg-slate-800 text-white rounded text-xs font-medium transition-colors"
                    [attr.data-testid]="'view-btn-' + item.auditId"
                  >
                    Ver Detalle
                  </button>
                </td>
              </tr>
            } @empty {
              <tr>
                <td colspan="6" class="p-8 text-center text-slate-400 text-xs">
                  <div class="space-y-1">
                    <span class="text-xl block">📂</span>
                    <p class="font-medium text-slate-600">No se encontraron auditorías registradas.</p>
                    <p class="text-[11px]">Intenta modificar los filtros de búsqueda o realiza nuevas pruebas desde el Dashboard.</p>
                  </div>
                </td>
              </tr>
            }
          </tbody>
        </table>
      </div>

      <!-- Pagination Controls Bar -->
      <div class="p-3 border-t border-slate-200 bg-slate-50 flex items-center justify-between text-xs text-slate-600">
        <div>
          Página <span class="font-bold text-slate-800">{{ currentPage() }}</span> de
          <span class="font-bold text-slate-800">{{ totalPages() }}</span>
        </div>

        <div class="flex items-center gap-2">
          <button
            type="button"
            (click)="onPreviousPage()"
            [disabled]="!hasPreviousPage() || isLoading()"
            class="px-3 py-1 bg-white border border-slate-300 rounded font-medium hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            data-testid="prev-page-btn"
          >
            &larr; Anterior
          </button>
          <button
            type="button"
            (click)="onNextPage()"
            [disabled]="!hasNextPage() || isLoading()"
            class="px-3 py-1 bg-white border border-slate-300 rounded font-medium hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            data-testid="next-page-btn"
          >
            Siguiente &rarr;
          </button>
        </div>
      </div>
    </div>
  `,
  styles: [
    `
      .table-auto {
        table-layout: auto;
      }
      .flex {
        display: flex;
      }
      .flex-col {
        flex-direction: column;
      }
      .flex-1 {
        flex: 1 1 0%;
      }
      .flex-wrap {
        flex-wrap: wrap;
      }
      .items-center {
        align-items: center;
      }
      .justify-between {
        justify-content: space-between;
      }
      .gap-1 {
        gap: 0.25rem;
      }
      .gap-1\\.5 {
        gap: 0.375rem;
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
      .p-3 {
        padding: 0.75rem;
      }
      .p-8 {
        padding: 2rem;
      }
      .px-3 {
        padding-left: 0.75rem;
        padding-right: 0.75rem;
      }
      .py-1 {
        padding-top: 0.25rem;
        padding-bottom: 0.25rem;
      }
      .px-2 {
        padding-left: 0.5rem;
        padding-right: 0.5rem;
      }
      .py-0\\.5 {
        padding-top: 0.125rem;
        padding-bottom: 0.125rem;
      }
      .px-1\\.5 {
        padding-left: 0.375rem;
        padding-right: 0.375rem;
      }
      .space-y-1 > * + * {
        margin-top: 0.25rem;
      }
      .overflow-hidden {
        overflow: hidden;
      }
      .overflow-x-auto {
        overflow-x: auto;
      }
      .rounded-lg {
        border-radius: 0.5rem;
      }
      .rounded {
        border-radius: 0.25rem;
      }
      .border {
        border-width: 1px;
        border-style: solid;
      }
      .border-b {
        border-bottom-width: 1px;
        border-bottom-style: solid;
      }
      .border-t {
        border-top-width: 1px;
        border-top-style: solid;
      }
      .border-slate-200 {
        border-color: #e2e8f0;
      }
      .border-slate-300 {
        border-color: #cbd5e1;
      }
      .border-emerald-200 {
        border-color: #a7f3d0;
      }
      .border-rose-300 {
        border-color: #fca5a5;
      }
      .border-amber-300 {
        border-color: #fde68a;
      }
      .bg-white {
        background-color: #ffffff;
      }
      .bg-slate-50 {
        background-color: #f8fafc;
      }
      .bg-slate-100 {
        background-color: #f1f5f9;
      }
      .bg-blue-50 {
        background-color: #eff6ff;
      }
      .bg-emerald-50 {
        background-color: #ecfdf5;
      }
      .bg-rose-50 {
        background-color: #fef2f2;
      }
      .bg-amber-50 {
        background-color: #fffbeb;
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
      .text-slate-900 {
        color: #0f172a;
      }
      .text-slate-800 {
        color: #1e293b;
      }
      .text-slate-700 {
        color: #334155;
      }
      .text-slate-600 {
        color: #475569;
      }
      .text-slate-500 {
        color: #64748b;
      }
      .text-slate-400 {
        color: #94a3b8;
      }
      .text-emerald-700 {
        color: #047857;
      }
      .text-rose-700 {
        color: #b91c1c;
      }
      .text-amber-800 {
        color: #92400e;
      }
      .text-xs {
        font-size: 0.75rem;
      }
      .text-sm {
        font-size: 0.875rem;
      }
      .text-xl {
        font-size: 1.25rem;
      }
      .text-\\[10px\\] {
        font-size: 10px;
      }
      .text-\\[11px\\] {
        font-size: 11px;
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
      .italic {
        font-style: italic;
      }
      .text-left {
        text-align: left;
      }
      .text-right {
        text-align: right;
      }
      .text-center {
        text-align: center;
      }
      .w-full {
        width: 100%;
      }
      .shadow-sm {
        box-shadow: 0 1px 2px 0 rgba(0, 0, 0, 0.05);
      }
      .animate-pulse {
        animation: pulse 2s cubic-bezier(0.4, 0, 0.6, 1) infinite;
      }
      @keyframes pulse {
        0%, 100% { opacity: 1; }
        50% { opacity: .5; }
      }
    `,
  ],
})
export class AuditHistoryTableComponent {
  readonly items = input.required<AuditHistoryItem[]>();
  readonly selectedAuditId = input<string | null>(null);
  readonly currentPage = input<number>(1);
  readonly totalPages = input<number>(1);
  readonly totalItems = input<number>(0);
  readonly hasNextPage = input<boolean>(false);
  readonly hasPreviousPage = input<boolean>(false);
  readonly isLoading = input<boolean>(false);

  readonly selectAudit = output<string>();
  readonly pageChange = output<number>();

  onSelect(auditId: string): void {
    this.selectAudit.emit(auditId);
  }

  onPreviousPage(): void {
    if (this.hasPreviousPage()) {
      this.pageChange.emit(this.currentPage() - 1);
    }
  }

  onNextPage(): void {
    if (this.hasNextPage()) {
      this.pageChange.emit(this.currentPage() + 1);
    }
  }
}
