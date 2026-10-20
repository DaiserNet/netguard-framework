import { computed, inject, Injectable, signal } from '@angular/core';
import { finalize } from 'rxjs';
import { EvaluationResult } from '../../realtime/models/realtime-event.model';
import { AuditsApiService } from '../data-access/audits-api.service';
import {
  AuditDetail,
  AuditHistoryFilters,
  AuditHistoryItem,
} from '../models/audit.model';

@Injectable({
  providedIn: 'root',
})
export class AuditsFacade {
  private readonly api = inject(AuditsApiService);

  // State Signals
  private readonly historyState = signal<AuditHistoryItem[]>([]);
  private readonly totalState = signal<number>(0);
  private readonly pageState = signal<number>(1);
  private readonly pageSizeState = signal<number>(20);

  readonly filterFrom = signal<string>('');
  readonly filterTo = signal<string>('');
  readonly filterNodeId = signal<string>('');
  readonly filterEvaluation = signal<'ALL' | EvaluationResult>('ALL');

  private readonly selectedAuditState = signal<AuditDetail | null>(null);
  private readonly isLoadingHistoryState = signal<boolean>(false);
  private readonly isLoadingDetailState = signal<boolean>(false);
  private readonly errorState = signal<string | null>(null);

  // Readonly Signals
  readonly historyItems = this.historyState.asReadonly();
  readonly total = this.totalState.asReadonly();
  readonly page = this.pageState.asReadonly();
  readonly pageSize = this.pageSizeState.asReadonly();
  readonly selectedAudit = this.selectedAuditState.asReadonly();
  readonly isLoadingHistory = this.isLoadingHistoryState.asReadonly();
  readonly isLoadingDetail = this.isLoadingDetailState.asReadonly();
  readonly error = this.errorState.asReadonly();

  // Computed Signals
  readonly totalPages = computed(() => {
    const totalItems = this.totalState();
    const size = this.pageSizeState();
    return Math.max(1, Math.ceil(totalItems / size));
  });

  readonly hasNextPage = computed(() => this.pageState() < this.totalPages());
  readonly hasPreviousPage = computed(() => this.pageState() > 1);

  readonly hasActiveFilters = computed(() => {
    return !!(
      this.filterFrom() ||
      this.filterTo() ||
      this.filterNodeId() ||
      this.filterEvaluation() !== 'ALL'
    );
  });

  loadHistory(): void {
    this.isLoadingHistoryState.set(true);
    this.errorState.set(null);

    const query: Partial<AuditHistoryFilters> = {
      page: this.pageState(),
      pageSize: this.pageSizeState(),
      from: this.filterFrom() || undefined,
      to: this.filterTo() || undefined,
      nodeId: this.filterNodeId() || undefined,
      evaluation: this.filterEvaluation() !== 'ALL' ? this.filterEvaluation() : undefined,
    };

    this.api
      .getAuditHistory(query)
      .pipe(
        finalize(() => {
          this.isLoadingHistoryState.set(false);
        })
      )
      .subscribe({
        next: (response) => {
          this.historyState.set(response.items);
          this.totalState.set(response.total);
        },
        error: (err) => {
          this.errorState.set(
            err?.error?.message ?? 'Error al cargar el historial de auditorías.'
          );
        },
      });
  }

  setFilters(filters: {
    from?: string;
    to?: string;
    nodeId?: string;
    evaluation?: 'ALL' | EvaluationResult;
  }): void {
    if (filters.from !== undefined) this.filterFrom.set(filters.from);
    if (filters.to !== undefined) this.filterTo.set(filters.to);
    if (filters.nodeId !== undefined) this.filterNodeId.set(filters.nodeId);
    if (filters.evaluation !== undefined) this.filterEvaluation.set(filters.evaluation);

    this.pageState.set(1);
    this.loadHistory();
  }

  changePage(newPage: number): void {
    if (newPage >= 1 && newPage <= this.totalPages() && newPage !== this.pageState()) {
      this.pageState.set(newPage);
      this.loadHistory();
    }
  }

  changePageSize(newSize: number): void {
    if (newSize > 0 && newSize !== this.pageSizeState()) {
      this.pageSizeState.set(newSize);
      this.pageState.set(1);
      this.loadHistory();
    }
  }

  resetFilters(): void {
    this.filterFrom.set('');
    this.filterTo.set('');
    this.filterNodeId.set('');
    this.filterEvaluation.set('ALL');
    this.pageState.set(1);
    this.loadHistory();
  }

  selectAudit(auditId: string): void {
    this.isLoadingDetailState.set(true);
    this.errorState.set(null);

    this.api
      .getAuditById(auditId)
      .pipe(
        finalize(() => {
          this.isLoadingDetailState.set(false);
        })
      )
      .subscribe({
        next: (detail) => {
          this.selectedAuditState.set(detail);
        },
        error: (err) => {
          this.errorState.set(
            err?.error?.message ?? `Error al obtener el detalle de la auditoría ${auditId}.`
          );
        },
      });
  }

  clearSelectedAudit(): void {
    this.selectedAuditState.set(null);
  }
}
