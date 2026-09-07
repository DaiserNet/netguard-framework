import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { EvaluationResult, RealtimeTimeRange } from '../../models/realtime-event.model';
import { RealtimeEventsFacade } from '../../facades/realtime-events.facade';
import { RealtimeEventCardComponent } from '../realtime-event-card/realtime-event-card.component';

@Component({
  selector: 'app-realtime-events-feed',
  standalone: true,
  imports: [FormsModule, RealtimeEventCardComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="realtime-feed bg-white rounded-lg border border-slate-200 shadow-sm p-4 space-y-4">
      <!-- Feed Header with Live Pulse -->
      <div class="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
        <div class="flex items-center gap-2.5">
          <div class="relative flex h-3 w-3">
            <span class="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
            <span class="relative inline-flex rounded-full h-3 w-3 bg-emerald-500"></span>
          </div>
          <div>
            <h2 class="text-sm font-bold text-slate-800">Eventos de Auditoría en Tiempo Real</h2>
            <p class="text-[11px] text-slate-400">Transmisión en vivo vía WebSocket (/ws) desde nodos ESP32 y motor de evaluación</p>
          </div>
        </div>

        <div class="flex items-center gap-2">
          @if (facade.records().length > 0) {
            <button
              type="button"
              (click)="facade.clearRecords()"
              class="px-2.5 py-1 text-xs text-slate-600 bg-slate-100 hover:bg-slate-200 rounded border border-slate-200 transition-colors"
              title="Limpiar registro actual de eventos"
            >
              Limpiar Registro
            </button>
          }
        </div>
      </div>

      <!-- KPI Summary Counters -->
      <div class="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <!-- Total -->
        <div class="p-3 bg-slate-50 border border-slate-200 rounded-lg">
          <span class="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Total Eventos</span>
          <span class="text-xl font-bold font-mono text-slate-800" data-testid="total-count">
            {{ facade.totalCount() }}
          </span>
        </div>

        <!-- PASS -->
        <div class="p-3 bg-emerald-50 border border-emerald-200 rounded-lg">
          <span class="text-[10px] font-bold text-emerald-700 uppercase tracking-wider block">Aprobados (PASS)</span>
          <span class="text-xl font-bold font-mono text-emerald-700" data-testid="pass-count">
            {{ facade.passCount() }}
          </span>
        </div>

        <!-- FAIL -->
        <div class="p-3 bg-rose-50 border border-rose-300 rounded-lg">
          <span class="text-[10px] font-bold text-rose-700 uppercase tracking-wider block">Brechas (FAIL)</span>
          <span class="text-xl font-bold font-mono text-rose-700" data-testid="fail-count">
            {{ facade.failCount() }}
          </span>
        </div>

        <!-- ERROR -->
        <div class="p-3 bg-amber-50 border border-amber-200 rounded-lg">
          <span class="text-[10px] font-bold text-amber-700 uppercase tracking-wider block">Errores (ERROR)</span>
          <span class="text-xl font-bold font-mono text-amber-800" data-testid="error-count">
            {{ facade.errorCount() }}
          </span>
        </div>
      </div>

      <!-- Filter Controls Toolbar -->
      <div class="flex flex-wrap items-center gap-3 p-3 bg-slate-50 rounded-lg border border-slate-200 text-xs">
        <!-- Search by Audit / Node -->
        <div class="flex-1 min-w-[200px]">
          <input
            type="text"
            [ngModel]="searchQuery"
            (ngModelChange)="onSearchChange($event)"
            placeholder="Filtrar por ID de Auditoría o Nodo..."
            class="w-full px-3 py-1.5 bg-white border border-slate-300 rounded text-xs focus:outline-none focus:ring-1 focus:ring-blue-500 font-mono"
            data-testid="search-input"
          />
        </div>

        <!-- Evaluation Filter Buttons -->
        <div class="flex items-center gap-1">
          <span class="text-[11px] text-slate-400 font-semibold mr-1">Resultado:</span>
          <button
            type="button"
            (click)="facade.setEvaluationFilter('ALL')"
            [class.active-filter]="facade.filterEvaluation() === 'ALL'"
            class="filter-pill"
          >
            Todos
          </button>
          <button
            type="button"
            (click)="facade.setEvaluationFilter('PASS')"
            [class.active-pass]="facade.filterEvaluation() === 'PASS'"
            class="filter-pill"
          >
            PASS
          </button>
          <button
            type="button"
            (click)="facade.setEvaluationFilter('FAIL')"
            [class.active-fail]="facade.filterEvaluation() === 'FAIL'"
            class="filter-pill"
          >
            FAIL
          </button>
          <button
            type="button"
            (click)="facade.setEvaluationFilter('ERROR')"
            [class.active-error]="facade.filterEvaluation() === 'ERROR'"
            class="filter-pill"
          >
            ERROR
          </button>
        </div>

        <!-- Time Range Select -->
        <div class="flex items-center gap-1">
          <span class="text-[11px] text-slate-400 font-semibold">Tiempo:</span>
          <select
            [ngModel]="facade.filterTimeRange()"
            (ngModelChange)="facade.setTimeRangeFilter($event)"
            class="px-2 py-1 bg-white border border-slate-300 rounded text-xs focus:outline-none"
            data-testid="timerange-select"
          >
            <option value="all">Todo</option>
            <option value="15m">Últimos 15m</option>
            <option value="1h">Última 1h</option>
            <option value="24h">Últimas 24h</option>
          </select>
        </div>

        <!-- Clear Filters Button -->
        @if (facade.filterAuditId() || facade.filterNodeId() || facade.filterEvaluation() !== 'ALL' || facade.filterTimeRange() !== 'all') {
          <button
            type="button"
            (click)="resetFilters()"
            class="text-blue-600 hover:text-blue-800 font-semibold underline text-xs ml-auto"
            data-testid="reset-filters-btn"
          >
            Restablecer
          </button>
        }
      </div>

      <!-- Events List Feed -->
      <div class="space-y-3" [style.maxHeight]="maxHeight()" [class.overflow-y-auto]="maxHeight() !== 'none'">
        @for (record of displayedRecords(); track record.executionId) {
          <app-realtime-event-card [record]="record" />
        } @empty {
          <div class="p-8 text-center bg-slate-50 rounded-lg border border-dashed border-slate-300 text-slate-500">
            @if (facade.records().length === 0) {
              <div class="space-y-2">
                <span class="text-2xl">📡</span>
                <p class="text-xs font-semibold text-slate-700">Esperando telemetría en tiempo real...</p>
                <p class="text-[11px] text-slate-400 max-w-sm mx-auto">
                  Los eventos de prueba ordenados desde el Dashboard aparecerán aquí automáticamente al ser recibidos y evaluados por el Backend.
                </p>
              </div>
            } @else {
              <div class="space-y-2">
                <p class="text-xs font-semibold text-slate-700">No hay eventos coincidentes con el filtro actual.</p>
                <button
                  type="button"
                  (click)="resetFilters()"
                  class="px-3 py-1 bg-white border border-slate-300 rounded text-xs hover:bg-slate-50"
                >
                  Limpiar filtros
                </button>
              </div>
            }
          </div>
        }
      </div>
    </div>
  `,
  styles: [
    `
      .realtime-feed {
        font-family: inherit;
      }
      .filter-pill {
        padding: 0.25rem 0.625rem;
        border-radius: 0.25rem;
        font-size: 0.6875rem;
        font-weight: 600;
        background-color: #ffffff;
        border: 1px solid #cbd5e1;
        color: #475569;
        cursor: pointer;
        transition: all 150ms ease;
      }
      .filter-pill:hover {
        background-color: #f1f5f9;
      }
      .active-filter {
        background-color: #0f172a;
        color: #ffffff;
        border-color: #0f172a;
      }
      .active-pass {
        background-color: #059669;
        color: #ffffff;
        border-color: #059669;
      }
      .active-fail {
        background-color: #dc2626;
        color: #ffffff;
        border-color: #dc2626;
      }
      .active-error {
        background-color: #d97706;
        color: #ffffff;
        border-color: #d97706;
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
      .justify-between {
        justify-content: space-between;
      }
      .gap-1 {
        gap: 0.25rem;
      }
      .gap-2 {
        gap: 0.5rem;
      }
      .gap-2\\.5 {
        gap: 0.625rem;
      }
      .gap-3 {
        gap: 0.75rem;
      }
      .grid {
        display: grid;
      }
      .grid-cols-2 {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
      @media (min-width: 640px) {
        .sm\\:grid-cols-4 {
          grid-template-columns: repeat(4, minmax(0, 1fr));
        }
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
      .pb-3 {
        padding-bottom: 0.75rem;
      }
      .px-3 {
        padding-left: 0.75rem;
        padding-right: 0.75rem;
      }
      .py-1\\.5 {
        padding-top: 0.375rem;
        padding-bottom: 0.375rem;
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
      .space-y-4 > * + * {
        margin-top: 1rem;
      }
      .space-y-3 > * + * {
        margin-top: 0.75rem;
      }
      .space-y-2 > * + * {
        margin-top: 0.5rem;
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
      .border-dashed {
        border-style: dashed;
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
      .border-emerald-200 {
        border-color: #a7f3d0;
      }
      .border-rose-300 {
        border-color: #fca5a5;
      }
      .border-amber-200 {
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
      .bg-emerald-50 {
        background-color: #ecfdf5;
      }
      .bg-rose-50 {
        background-color: #fef2f2;
      }
      .bg-amber-50 {
        background-color: #fffbeb;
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
      .text-amber-700 {
        color: #b45309;
      }
      .text-amber-800 {
        color: #92400e;
      }
      .text-blue-600 {
        color: #2563eb;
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
      .text-2xl {
        font-size: 1.5rem;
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
      .uppercase {
        text-transform: uppercase;
      }
      .tracking-wider {
        letter-spacing: 0.05em;
      }
      .w-full {
        width: 100%;
      }
      .min-w-\\[200px\\] {
        min-width: 200px;
      }
      .flex-1 {
        flex: 1 1 0%;
      }
      .ml-auto {
        margin-left: auto;
      }
      .mr-1 {
        margin-right: 0.25rem;
      }
      .block {
        display: block;
      }
      .text-center {
        text-align: center;
      }
      .shadow-sm {
        box-shadow: 0 1px 2px 0 rgba(0, 0, 0, 0.05);
      }
      .overflow-y-auto {
        overflow-y: auto;
      }
      .animate-ping {
        animation: ping 1s cubic-bezier(0, 0, 0.2, 1) infinite;
      }
      @keyframes ping {
        75%, 100% {
          transform: scale(2);
          opacity: 0;
        }
      }
      .relative {
        position: relative;
      }
      .absolute {
        position: absolute;
      }
      .h-3 {
        height: 0.75rem;
      }
      .w-3 {
        width: 0.75rem;
      }
      .h-full {
        height: 100%;
      }
      .rounded-full {
        border-radius: 9999px;
      }
      .bg-emerald-400 {
        background-color: #34d399;
      }
      .bg-emerald-500 {
        background-color: #10b981;
      }
      .opacity-75 {
        opacity: 0.75;
      }
    `,
  ],
})
export class RealtimeEventsFeedComponent {
  readonly facade = inject(RealtimeEventsFacade);

  readonly maxHeight = input<string>('none');
  readonly maxDisplayItems = input<number>(50);

  searchQuery = '';

  displayedRecords() {
    const list = this.facade.filteredRecords();
    const max = this.maxDisplayItems();
    return list.slice(0, max);
  }

  onSearchChange(val: string): void {
    this.searchQuery = val;
    this.facade.setAuditFilter(val);
    this.facade.setNodeFilter(val);
  }

  resetFilters(): void {
    this.searchQuery = '';
    this.facade.clearFilters();
  }
}
