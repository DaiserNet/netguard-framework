import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TimeAgoPipe } from '../../../../shared/pipes/time-ago.pipe';
import { ExpectedResult } from '../../../test-cases/models/test-case.model';
import { RealtimeAuditRecord } from '../../models/realtime-event.model';
import { EvaluationBadgeComponent } from '../evaluation-badge/evaluation-badge.component';

@Component({
  selector: 'app-realtime-event-card',
  standalone: true,
  imports: [EvaluationBadgeComponent, TimeAgoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <article
      class="event-card rounded-lg border p-4 transition-all duration-200"
      [class]="cardContainerClass()"
      [attr.data-execution-id]="record().executionId"
      [attr.data-evaluation]="record().evaluation || 'PENDING'"
    >
      <!-- Top Row: Evaluation Badge + Status + Timestamp -->
      <div class="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
        <div class="flex items-center gap-2">
          <app-evaluation-badge [evaluation]="record().evaluation" size="sm" />
          <span class="text-xs font-mono px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-semibold">
            {{ record().executionStatus }}
          </span>
        </div>

        <div class="flex items-center gap-1.5 text-xs text-slate-400">
          <span class="font-mono text-[11px]" [title]="record().timestamp">
            {{ record().timestamp | timeAgo }}
          </span>
        </div>
      </div>

      <!-- Center Row: Node Path & Flow -->
      <div class="py-3 flex flex-wrap items-center justify-between gap-3">
        <div class="flex items-center gap-2 text-sm font-semibold">
          <div class="flex items-center gap-1.5 bg-slate-100 text-slate-800 px-2.5 py-1 rounded font-mono text-xs">
            <span class="text-slate-400 text-[10px]">ORIGEN:</span>
            <span>{{ record().sourceNodeId || record().nodeId }}</span>
          </div>

          <span class="text-slate-400 font-bold">&rarr;</span>

          <div class="flex items-center gap-1.5 bg-slate-100 text-slate-800 px-2.5 py-1 rounded font-mono text-xs">
            <span class="text-slate-400 text-[10px]">DESTINO:</span>
            <span>{{ record().targetId }}</span>
          </div>
        </div>

        <div class="flex items-center gap-2 text-xs text-slate-500 font-mono">
          <span class="px-2 py-0.5 bg-slate-50 border border-slate-200 rounded">
            Audit: {{ record().auditId }}
          </span>
          <span class="px-2 py-0.5 bg-slate-50 border border-slate-200 rounded">
            TC: {{ record().testCaseId }}
          </span>
        </div>
      </div>

      <!-- Expected vs Observed Comparison Grid -->
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 pb-1">
        <!-- Expected Block -->
        <div class="p-2.5 rounded bg-slate-50 border border-slate-200">
          <span class="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
            Esperado (Baseline)
          </span>
          @if (record().expectedResult; as exp) {
            <div class="text-xs font-mono flex items-center gap-1.5">
              <span class="text-slate-500">Resultado:</span>
              <span class="font-bold px-2 py-0.5 rounded border" [class]="resultClass(exp)">
                {{ exp }}
              </span>
            </div>
          } @else {
            <span class="text-xs text-slate-400 italic">No especificado</span>
          }
        </div>

        <!-- Observed Block -->
        <div
          class="p-2.5 rounded border"
          [class.bg-rose-50]="record().evaluation === 'FAIL'"
          [class.border-rose-300]="record().evaluation === 'FAIL'"
          [class.bg-emerald-50]="record().evaluation === 'PASS'"
          [class.border-emerald-300]="record().evaluation === 'PASS'"
          [class.bg-slate-50]="record().evaluation !== 'FAIL' && record().evaluation !== 'PASS'"
          [class.border-slate-200]="record().evaluation !== 'FAIL' && record().evaluation !== 'PASS'"
        >
          <span
            class="block text-[11px] font-bold uppercase tracking-wider mb-1"
            [class.text-rose-700]="record().evaluation === 'FAIL'"
            [class.text-emerald-700]="record().evaluation === 'PASS'"
            [class.text-slate-500]="record().evaluation !== 'FAIL' && record().evaluation !== 'PASS'"
          >
            Observado (Telemetría ESP32)
          </span>
          @if (record().observedResult; as obs) {
            <div class="text-xs font-mono flex items-center gap-1.5">
              <span class="text-slate-500">Resultado:</span>
              <span class="font-bold px-2 py-0.5 rounded border" [class]="resultClass(obs)">
                {{ obs }}
              </span>
            </div>
          } @else {
            <span class="text-xs text-slate-400 italic">A la espera de telemetría...</span>
          }
        </div>
      </div>

      <!-- Evaluation Alert Banner for FAIL (Security Alert) -->
      @if (record().evaluation === 'FAIL') {
        <div class="mt-2.5 p-2 bg-rose-50 border border-rose-200 rounded flex items-center gap-2 text-xs text-rose-800">
          <span class="text-base leading-none">🚨</span>
          <div>
            <span class="font-bold">Discrepancia detectada:</span>
            <span> El resultado observado difiere del comportamiento esperado de contención.</span>
          </div>
        </div>
      }
    </article>
  `,
  styles: [
    `
      .event-card {
        background-color: #ffffff;
      }
      .card-pass {
        border-color: #a7f3d0;
      }
      .card-fail {
        border-color: #f87171;
        box-shadow: 0 1px 3px 0 rgba(239, 68, 68, 0.15);
      }
      .card-error {
        border-color: #fde68a;
      }
      .card-pending {
        border-color: #e2e8f0;
      }

      .result-allowed {
        background-color: #f0fdf4;
        color: #15803d;
        border-color: #bbf7d0;
      }
      .result-blocked {
        background-color: #fef2f2;
        color: #b91c1c;
        border-color: #fecaca;
      }
      .result-unreachable {
        background-color: #f8fafc;
        color: #475569;
        border-color: #cbd5e1;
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
      .gap-1\\.5 {
        gap: 0.375rem;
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
      .grid-cols-1 {
        grid-template-columns: repeat(1, minmax(0, 1fr));
      }
      @media (min-width: 640px) {
        .sm\\:grid-cols-2 {
          grid-template-columns: repeat(2, minmax(0, 1fr));
        }
      }
      .p-4 {
        padding: 1rem;
      }
      .p-2 {
        padding: 0.5rem;
      }
      .p-2\\.5 {
        padding: 0.625rem;
      }
      .py-0\\.5 {
        padding-top: 0.125rem;
        padding-bottom: 0.125rem;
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
      .pb-1 {
        padding-bottom: 0.25rem;
      }
      .pb-2 {
        padding-bottom: 0.5rem;
      }
      .pt-2 {
        padding-top: 0.5rem;
      }
      .py-3 {
        padding-top: 0.75rem;
        padding-bottom: 0.75rem;
      }
      .mt-2\\.5 {
        margin-top: 0.625rem;
      }
      .mb-1 {
        margin-bottom: 0.25rem;
      }
      .rounded {
        border-radius: 0.25rem;
      }
      .rounded-lg {
        border-radius: 0.5rem;
      }
      .border {
        border-width: 1px;
        border-style: solid;
      }
      .border-b {
        border-bottom-width: 1px;
        border-bottom-style: solid;
      }
      .border-slate-100 {
        border-color: #f1f5f9;
      }
      .border-slate-200 {
        border-color: #e2e8f0;
      }
      .border-rose-200 {
        border-color: #fecaca;
      }
      .border-rose-300 {
        border-color: #fca5a5;
      }
      .border-emerald-300 {
        border-color: #6ee7b7;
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
      .bg-rose-50 {
        background-color: #fef2f2;
      }
      .bg-emerald-50 {
        background-color: #ecfdf5;
      }
      .text-slate-400 {
        color: #94a3b8;
      }
      .text-slate-500 {
        color: #64748b;
      }
      .text-slate-700 {
        color: #334155;
      }
      .text-slate-800 {
        color: #1e293b;
      }
      .text-emerald-700 {
        color: #047857;
      }
      .text-rose-700 {
        color: #b91c1c;
      }
      .text-rose-800 {
        color: #991b1b;
      }
      .text-xs {
        font-size: 0.75rem;
      }
      .text-sm {
        font-size: 0.875rem;
      }
      .text-base {
        font-size: 1rem;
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
      .italic {
        font-style: italic;
      }
      .leading-none {
        line-height: 1;
      }
    `,
  ],
})
export class RealtimeEventCardComponent {
  readonly record = input.required<RealtimeAuditRecord>();

  readonly cardContainerClass = computed(() => {
    const evaluation = this.record().evaluation;
    if (evaluation === 'PASS') return 'card-pass';
    if (evaluation === 'FAIL') return 'card-fail';
    if (evaluation === 'ERROR') return 'card-error';
    return 'card-pending';
  });

  resultClass(res: ExpectedResult | null | undefined): string {
    if (res === 'ALLOWED') return 'result-allowed';
    if (res === 'BLOCKED') return 'result-blocked';
    return 'result-unreachable';
  }
}
