import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { DatePipe } from '@angular/common';
import { EvaluationBadgeComponent } from '../../../realtime/components/evaluation-badge/evaluation-badge.component';
import { AuditDetail } from '../../models/audit.model';

@Component({
  selector: 'app-audit-detail-view',
  standalone: true,
  imports: [DatePipe, EvaluationBadgeComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './audit-detail-view.component.html',
  styleUrl: './audit-detail-view.component.scss',
})
export class AuditDetailViewComponent {
  readonly audit = input.required<AuditDetail>();
  readonly closeRequested = output<void>();

  readonly allExecutions = computed(() => {
    return this.audit().testCases.flatMap((tc) => tc.executions);
  });

  readonly totalExecutions = computed(() => this.allExecutions().length);

  readonly passCount = computed(() => {
    return this.allExecutions().filter((e) => e.evaluation === 'PASS').length;
  });

  readonly failCount = computed(() => {
    return this.allExecutions().filter((e) => e.evaluation === 'FAIL').length;
  });
}
