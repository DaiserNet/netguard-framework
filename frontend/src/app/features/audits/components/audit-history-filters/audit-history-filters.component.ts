import {
  ChangeDetectionStrategy,
  Component,
  effect,
  input,
  OnInit,
  output,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { EvaluationResult } from '../../../realtime/models/realtime-event.model';

@Component({
  selector: 'app-audit-history-filters',
  standalone: true,
  imports: [FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './audit-history-filters.component.html',
  styleUrl: './audit-history-filters.component.scss',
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
  readonly resetRequested = output<void>();

  nodeId = '';
  evaluation: 'ALL' | EvaluationResult = 'ALL';
  from = '';
  to = '';
  pageSize = 20;
  validationError = '';

  constructor() {
    effect(() => {
      this.nodeId = this.initialNodeId();
      this.evaluation = this.initialEvaluation();
      this.pageSize = this.initialPageSize();
      this.from = this.toLocalDateInput(this.initialFrom());
      this.to = this.toLocalDateInput(this.initialTo());
    });
  }

  ngOnInit(): void {
    this.nodeId = this.initialNodeId();
    this.evaluation = this.initialEvaluation();
    this.pageSize = this.initialPageSize();
    this.from = this.toLocalDateInput(this.initialFrom());
    this.to = this.toLocalDateInput(this.initialTo());
  }

  applyFilters(): void {
    this.validationError = '';
    if (this.from && this.to && new Date(this.from).getTime() > new Date(this.to).getTime()) {
      this.validationError = 'La fecha de inicio debe ser anterior o igual a la fecha final.';
      return;
    }
    // Format dates to ISO UTC strings with Z if provided
    let fromUtc = '';
    let toUtc = '';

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
      nodeId: this.nodeId.trim(),
      evaluation: this.evaluation,
      from: fromUtc,
      to: toUtc,
    });
  }

  onPageSizeChange(newSize: number): void {
    this.pageSizeChanged.emit(newSize);
  }

  onReset(): void {
    this.validationError = '';
    this.nodeId = '';
    this.evaluation = 'ALL';
    this.from = '';
    this.to = '';
    this.resetRequested.emit();
  }

  private toLocalDateInput(value: string): string {
    if (!value) return '';
    const date = new Date(value);
    if (isNaN(date.getTime())) return '';
    return new Date(date.getTime() - date.getTimezoneOffset() * 60_000)
      .toISOString()
      .slice(0, 16);
  }
}
