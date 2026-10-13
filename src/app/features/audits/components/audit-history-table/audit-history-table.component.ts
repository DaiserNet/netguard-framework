import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { DatePipe } from '@angular/common';
import { TimeAgoPipe } from '../../../../shared/pipes/time-ago.pipe';
import { AuditHistoryItem } from '../../models/audit.model';

@Component({
  selector: 'app-audit-history-table',
  standalone: true,
  imports: [DatePipe, TimeAgoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './audit-history-table.component.html',
  styleUrl: './audit-history-table.component.scss',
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
  readonly isLoadingDetail = input<boolean>(false);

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
