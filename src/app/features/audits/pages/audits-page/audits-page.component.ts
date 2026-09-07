import { ChangeDetectionStrategy, Component, inject, OnInit } from '@angular/core';
import { AuditDetailViewComponent } from '../../components/audit-detail-view/audit-detail-view.component';
import { AuditHistoryFiltersComponent } from '../../components/audit-history-filters/audit-history-filters.component';
import { AuditHistoryTableComponent } from '../../components/audit-history-table/audit-history-table.component';
import { AuditsFacade } from '../../facades/audits.facade';

@Component({
  selector: 'app-audits-page',
  standalone: true,
  imports: [
    AuditHistoryFiltersComponent,
    AuditHistoryTableComponent,
    AuditDetailViewComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="audits-page max-w-7xl mx-auto p-6 space-y-6">
      <!-- Header -->
      <div class="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <h1 class="text-2xl font-bold text-slate-900 tracking-tight">
            Historial de Auditorías de Red
          </h1>
          <p class="text-xs text-slate-500 mt-1">
            Consulta retrospectiva de auditorías ejecutadas, telemetría física de nodos ESP32 y verificación de políticas de contención.
          </p>
        </div>

        <div class="flex items-center gap-3">
          <button
            type="button"
            (click)="facade.loadHistory()"
            [disabled]="facade.isLoadingHistory()"
            class="px-4 py-2 bg-slate-900 text-white rounded-md text-xs font-medium hover:bg-slate-800 disabled:opacity-50 transition-colors flex items-center gap-2"
          >
            <span>Actualizar</span>
          </button>
        </div>
      </div>

      <!-- Error Message -->
      @if (facade.error(); as err) {
        <div class="p-3 bg-red-50 border border-red-200 rounded text-xs text-red-800 flex items-center justify-between shadow-sm">
          <span>&excl; {{ err }}</span>
          <button type="button" (click)="facade.loadHistory()" class="font-semibold underline ml-2">Reintentar</button>
        </div>
      }

      <!-- Detailed Audit View (when selected) -->
      @if (facade.selectedAudit(); as detail) {
        <div class="transition-all duration-300">
          <app-audit-detail-view
            [audit]="detail"
            (close)="facade.clearSelectedAudit()"
          />
        </div>
      }

      <!-- Search Filters -->
      <app-audit-history-filters
        [initialFrom]="facade.filterFrom()"
        [initialTo]="facade.filterTo()"
        [initialNodeId]="facade.filterNodeId()"
        [initialEvaluation]="facade.filterEvaluation()"
        [initialPageSize]="facade.pageSize()"
        [hasActiveFilters]="facade.hasActiveFilters()"
        [isLoading]="facade.isLoadingHistory()"
        (filtersChanged)="facade.setFilters($event)"
        (pageSizeChanged)="facade.changePageSize($event)"
        (reset)="facade.resetFilters()"
      />

      <!-- History Table -->
      <app-audit-history-table
        [items]="facade.historyItems()"
        [selectedAuditId]="facade.selectedAudit()?.auditId ?? null"
        [currentPage]="facade.page()"
        [totalPages]="facade.totalPages()"
        [totalItems]="facade.total()"
        [hasNextPage]="facade.hasNextPage()"
        [hasPreviousPage]="facade.hasPreviousPage()"
        [isLoading]="facade.isLoadingHistory()"
        (selectAudit)="facade.selectAudit($event)"
        (pageChange)="facade.changePage($event)"
      />
    </div>
  `,
  styles: [
    `
      .audits-page {
        font-family: inherit;
      }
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
      .p-3 {
        padding: 0.75rem;
      }
      .pb-4 {
        padding-bottom: 1rem;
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
      .gap-2 {
        gap: 0.5rem;
      }
      .gap-3 {
        gap: 0.75rem;
      }
      .gap-4 {
        gap: 1rem;
      }
      .rounded-md {
        border-radius: 0.375rem;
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
      .border-slate-200 {
        border-color: #e2e8f0;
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
      .bg-slate-800:hover {
        background-color: #1e293b;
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
      .text-slate-500 {
        color: #64748b;
      }
      .text-red-800 {
        color: #991b1b;
      }
      .text-xs {
        font-size: 0.75rem;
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
      .font-semibold {
        font-weight: 600;
      }
      .tracking-tight {
        letter-spacing: -0.025em;
      }
      .ml-2 {
        margin-left: 0.5rem;
      }
      .underline {
        text-decoration-line: underline;
      }
      .shadow-sm {
        box-shadow: 0 1px 2px 0 rgba(0, 0, 0, 0.05);
      }
      .transition-all {
        transition-property: all;
        transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
        transition-duration: 300ms;
      }
    `,
  ],
})
export class AuditsPageComponent implements OnInit {
  readonly facade = inject(AuditsFacade);

  ngOnInit(): void {
    this.facade.loadHistory();
  }
}
