import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { EvaluationResult } from '../../models/realtime-event.model';

@Component({
  selector: 'app-evaluation-badge',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <span
      class="inline-flex items-center gap-1.5 font-semibold rounded-full border transition-all"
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
        display: inline-block;
      }
      .inline-flex {
        display: inline-flex;
      }
      .items-center {
        align-items: center;
      }
      .gap-1\\.5 {
        gap: 0.375rem;
      }
      .rounded-full {
        border-radius: 9999px;
      }
      .border {
        border-width: 1px;
        border-style: solid;
      }
      .font-mono {
        font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      }
      .font-semibold {
        font-weight: 600;
      }
      .transition-all {
        transition-property: all;
        transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
        transition-duration: 150ms;
      }

      /* Sizes */
      .badge-sm {
        padding: 0.125rem 0.5rem;
        font-size: 0.6875rem;
        line-height: 0.875rem;
      }
      .badge-md {
        padding: 0.25rem 0.75rem;
        font-size: 0.75rem;
        line-height: 1rem;
      }

      /* Evaluation States */
      .badge-pass {
        background-color: #ecfdf5;
        color: #047857;
        border-color: #a7f3d0;
      }
      .badge-fail {
        background-color: #fef2f2;
        color: #b91c1c;
        border-color: #f87171;
        box-shadow: 0 0 0 1px rgba(239, 68, 68, 0.2);
      }
      .badge-error {
        background-color: #fffbeb;
        color: #b45309;
        border-color: #fde68a;
      }
      .badge-pending {
        background-color: #f8fafc;
        color: #64748b;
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
