import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { EvaluationResult } from '../../models/realtime-event.model';

@Component({
  selector: 'app-evaluation-badge',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <span
      class="eval-badge"
      [class]="badgeClasses()"
      [attr.data-evaluation]="evaluation() || 'PENDING'"
      [attr.aria-label]="ariaLabel()"
    >
      @if (showIcon()) {
        <span class="icon-indicator font-mono" aria-hidden="true">{{ iconText() }}</span>
      }
      @if (showLabel()) {
        <span>{{ labelText() }}</span>
      }
    </span>
  `,
  styles: [
    `
      :host {
        display: inline-flex;
        vertical-align: middle;
      }

      .eval-badge {
        display: inline-flex;
        align-items: center;
        gap: 0.35rem;
        font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
        font-weight: 700;
        letter-spacing: 0.05em;
        border-radius: 9999px;
        border-width: 1px;
        border-style: solid;
        transition: all 150ms ease;
      }

      .badge-sm {
        padding: 0.15rem 0.5rem;
        font-size: 0.6875rem;
        line-height: 1;
      }

      .badge-md {
        padding: 0.25rem 0.75rem;
        font-size: 0.75rem;
        line-height: 1.1;
      }

      .icon-indicator {
        font-size: 0.85em;
        line-height: 1;
      }

      .badge-pass {
        background-color: #ecfdf5;
        color: #065f46;
        border-color: #6ee7b7;
        box-shadow: 0 1px 2px rgba(5, 150, 105, 0.1);
      }

      .badge-fail {
        background-color: #fef2f2;
        color: #991b1b;
        border-color: #f87171;
        box-shadow: 0 1px 3px rgba(239, 68, 68, 0.18);
      }

      .badge-error {
        background-color: #fffbeb;
        color: #92400e;
        border-color: #fcd34d;
        box-shadow: 0 1px 2px rgba(217, 119, 6, 0.1);
      }

      .badge-pending {
        background-color: #f8fafc;
        color: #475569;
        border-color: #cbd5e1;
      }
    `,
  ],
})
export class EvaluationBadgeComponent {
  readonly evaluation = input<EvaluationResult | null | undefined>(null);
  readonly showIcon = input<boolean>(true);
  readonly showLabel = input<boolean>(true);
  readonly size = input<'sm' | 'md'>('md');

  readonly badgeClasses = computed(() => {
    const sClass = this.size() === 'sm' ? 'badge-sm' : 'badge-md';
    const evalVal = this.evaluation();

    if (evalVal === 'PASS') {
      return `${sClass} badge-pass`;
    }
    if (evalVal === 'FAIL') {
      return `${sClass} badge-fail`;
    }
    if (evalVal === 'ERROR') {
      return `${sClass} badge-error`;
    }
    return `${sClass} badge-pending`;
  });

  readonly iconText = computed(() => {
    const evalVal = this.evaluation();
    if (evalVal === 'PASS') return '✓';
    if (evalVal === 'FAIL') return '✗';
    if (evalVal === 'ERROR') return '⚠';
    return '⏱';
  });

  readonly labelText = computed(() => {
    const evalVal = this.evaluation();
    if (evalVal === 'PASS') return 'PASS';
    if (evalVal === 'FAIL') return 'FAIL';
    if (evalVal === 'ERROR') return 'ERROR';
    return 'EN CURSO';
  });

  readonly ariaLabel = computed(() => {
    const evalVal = this.evaluation();
    if (evalVal === 'PASS') return 'Resultado de auditoría: Aprobado (PASS)';
    if (evalVal === 'FAIL') return 'Resultado de auditoría: Fallido / Brecha (FAIL)';
    if (evalVal === 'ERROR') return 'Resultado de auditoría: Error de ejecución (ERROR)';
    return 'Resultado de auditoría: En curso o pendiente';
  });
}
