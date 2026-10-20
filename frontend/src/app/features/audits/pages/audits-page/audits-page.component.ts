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
  templateUrl: './audits-page.component.html',
  styleUrl: './audits-page.component.scss',
})
export class AuditsPageComponent implements OnInit {
  readonly facade = inject(AuditsFacade);

  ngOnInit(): void {
    this.facade.loadHistory();
  }
}
