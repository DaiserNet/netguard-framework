import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { DatePipe } from '@angular/common';
import { EvaluationBadgeComponent } from '../../../realtime/components/evaluation-badge/evaluation-badge.component';
import { AuditDetail } from '../../models/audit.model';

@Component({
  selector: 'app-audit-detail-view',
  standalone: true,
  imports: [DatePipe, EvaluationBadgeComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="bg-white rounded-lg border border-slate-200 shadow-sm p-5 space-y-6">
      <!-- Detail Header -->
      <div class="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200">
        <div>
          <div class="flex items-center gap-2">
            <span class="text-xs font-bold uppercase tracking-wider text-slate-400">Inspección de Auditoría</span>
            <span class="px-2 py-0.5 rounded bg-blue-50 text-blue-700 font-mono text-xs font-bold border border-blue-200">
              {{ audit().auditId }}
            </span>
          </div>
          <h2 class="text-lg font-bold text-slate-900 tracking-tight mt-1">
            Casos de Prueba y Telemetría Observada
          </h2>
        </div>

        <div class="flex items-center gap-3">
          <button
            type="button"
            (click)="close.emit()"
            class="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded text-xs font-semibold border border-slate-300 transition-colors"
            data-testid="close-detail-btn"
          >
            &times; Cerrar Detalle
          </button>
        </div>
      </div>

      <!-- Overview Stats Banner -->
      <div class="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div class="p-3 bg-slate-50 border border-slate-200 rounded-lg">
          <span class="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Casos Definidos</span>
          <span class="text-xl font-bold font-mono text-slate-800">{{ audit().testCases.length }}</span>
        </div>

        <div class="p-3 bg-slate-50 border border-slate-200 rounded-lg">
          <span class="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Ejecuciones Totales</span>
          <span class="text-xl font-bold font-mono text-slate-800">{{ totalExecutions() }}</span>
        </div>

        <div class="p-3 bg-emerald-50 border border-emerald-200 rounded-lg">
          <span class="text-[10px] font-bold text-emerald-700 uppercase tracking-wider block">Aprobados (PASS)</span>
          <span class="text-xl font-bold font-mono text-emerald-700">{{ passCount() }}</span>
        </div>

        <div class="p-3 bg-rose-50 border border-rose-200 rounded-lg">
          <span class="text-[10px] font-bold text-rose-700 uppercase tracking-wider block">Brechas (FAIL)</span>
          <span class="text-xl font-bold font-mono text-rose-700">{{ failCount() }}</span>
        </div>
      </div>

      <!-- Test Cases List -->
      <div class="space-y-4">
        @for (tc of audit().testCases; track tc.id) {
          <div class="border border-slate-200 rounded-lg overflow-hidden">
            <!-- TestCase Header -->
            <div class="bg-slate-50 p-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div class="flex items-center gap-2">
                <span class="font-mono font-bold text-slate-800">{{ tc.id }}</span>
                <span class="text-slate-400 font-bold">&bull;</span>
                <span class="font-mono px-2 py-0.5 rounded bg-white border border-slate-200 text-slate-700">
                  {{ tc.sourceNodeId }} &rarr; {{ tc.targetId }}
                </span>
              </div>

              <div class="flex items-center gap-2 font-mono text-[11px] text-slate-500">
                <span>Vector: <strong class="text-slate-700">{{ tc.vector }}</strong></span>
                <span>Protocolo: <strong class="text-slate-700">{{ tc.protocol }}</strong></span>
                @if (tc.port) {
                  <span>Puerto: <strong class="text-slate-700">{{ tc.port }}</strong></span>
                }
              </div>
            </div>

            <!-- Executions inside TestCase -->
            <div class="p-3 space-y-3 bg-white">
              @for (exec of tc.executions; track exec.executionId) {
                <div
                  class="p-3 rounded-lg border text-xs space-y-2 transition-all"
                  [class.border-rose-300]="exec.evaluation === 'FAIL'"
                  [class.bg-rose-50/20]="exec.evaluation === 'FAIL'"
                  [class.border-emerald-300]="exec.evaluation === 'PASS'"
                  [class.border-slate-200]="exec.evaluation !== 'FAIL' && exec.evaluation !== 'PASS'"
                >
                  <!-- Execution Top Row -->
                  <div class="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
                    <div class="flex items-center gap-2">
                      <app-evaluation-badge [evaluation]="exec.evaluation" size="sm" />
                      <span class="font-mono font-bold text-slate-800">
                        {{ exec.executionId }}
                      </span>
                      <span class="font-mono text-[11px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                        {{ exec.status }}
                      </span>
                    </div>

                    <div class="flex items-center gap-3 font-mono text-[11px] text-slate-500">
                      @if (exec.durationMs !== null) {
                        <span>Latencia: <strong class="text-slate-700">{{ exec.durationMs }} ms</strong></span>
                      }
                      <span>Fecha: {{ exec.createdAt | date: 'HH:mm:ss' }}</span>
                    </div>
                  </div>

                  <!-- Execution Expected vs Observed Grid -->
                  <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                    <div class="p-2 rounded bg-slate-50 border border-slate-200">
                      <span class="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-0.5">
                        Esperado
                      </span>
                      <span class="font-mono font-bold text-slate-800">
                        {{ exec.expectedResult }}
                      </span>
                    </div>

                    <div
                      class="p-2 rounded border"
                      [class.bg-rose-50]="exec.evaluation === 'FAIL'"
                      [class.border-rose-200]="exec.evaluation === 'FAIL'"
                      [class.text-rose-800]="exec.evaluation === 'FAIL'"
                      [class.bg-emerald-50]="exec.evaluation === 'PASS'"
                      [class.border-emerald-200]="exec.evaluation === 'PASS'"
                      [class.text-emerald-800]="exec.evaluation === 'PASS'"
                      [class.bg-slate-50]="exec.evaluation !== 'FAIL' && exec.evaluation !== 'PASS'"
                      [class.border-slate-200]="exec.evaluation !== 'FAIL' && exec.evaluation !== 'PASS'"
                      [class.text-slate-800]="exec.evaluation !== 'FAIL' && exec.evaluation !== 'PASS'"
                    >
                      <span class="block text-[10px] font-bold uppercase tracking-wider mb-0.5 opacity-70">
                        Observado (Telemetría)
                      </span>
                      <span class="font-mono font-bold">
                        {{ exec.observedResult ?? 'Sin telemetría confirmada' }}
                      </span>
                    </div>
                  </div>

                  <!-- Alert on FAIL -->
                  @if (exec.evaluation === 'FAIL') {
                    <div class="p-2 bg-rose-50 border border-rose-200 rounded flex items-center gap-2 text-rose-800 text-xs">
                      <span class="text-sm">🚨</span>
                      <span>
                        <strong>Brecha de contención detectada:</strong> El tráfico observado contradice la política esperada de aislamiento.
                      </span>
                    </div>
                  }
                </div>
              } @empty {
                <p class="text-xs text-slate-400 italic p-2">Este caso de prueba aún no cuenta con ejecuciones registradas.</p>
              }
            </div>
          </div>
        } @empty {
          <p class="text-xs text-slate-400 italic p-4 text-center">No se encontraron casos de prueba para esta auditoría.</p>
        }
      </div>
    </div>
  `,
  styles: [
    `
      .grid {
        display: grid;
      }
      .grid-cols-2 {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
      .grid-cols-1 {
        grid-template-columns: repeat(1, minmax(0, 1fr));
      }
      @media (min-width: 640px) {
        .sm\\:grid-cols-2 {
          grid-template-columns: repeat(2, minmax(0, 1fr));
        }
        .sm\\:grid-cols-4 {
          grid-template-columns: repeat(4, minmax(0, 1fr));
        }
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
      .p-5 {
        padding: 1.25rem;
      }
      .p-4 {
        padding: 1rem;
      }
      .p-3 {
        padding: 0.75rem;
      }
      .p-2 {
        padding: 0.5rem;
      }
      .pb-4 {
        padding-bottom: 1rem;
      }
      .pb-2 {
        padding-bottom: 0.5rem;
      }
      .pt-1 {
        padding-top: 0.25rem;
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
      .py-0\\.5 {
        padding-top: 0.125rem;
        padding-bottom: 0.125rem;
      }
      .px-1\\.5 {
        padding-left: 0.375rem;
        padding-right: 0.375rem;
      }
      .space-y-6 > * + * {
        margin-top: 1.5rem;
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
      .border-emerald-300 {
        border-color: #6ee7b7;
      }
      .border-rose-200 {
        border-color: #fecaca;
      }
      .border-rose-300 {
        border-color: #fca5a5;
      }
      .border-blue-200 {
        border-color: #bfdbfe;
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
      .bg-slate-200 {
        background-color: #e2e8f0;
      }
      .bg-emerald-50 {
        background-color: #ecfdf5;
      }
      .bg-rose-50 {
        background-color: #fef2f2;
      }
      .bg-blue-50 {
        background-color: #eff6ff;
      }
      .text-slate-900 {
        color: #0f172a;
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
      .text-emerald-800 {
        color: #065f46;
      }
      .text-rose-700 {
        color: #b91c1c;
      }
      .text-rose-800 {
        color: #991b1b;
      }
      .text-blue-700 {
        color: #1d4ed8;
      }
      .text-xs {
        font-size: 0.75rem;
      }
      .text-sm {
        font-size: 0.875rem;
      }
      .text-lg {
        font-size: 1.125rem;
      }
      .text-xl {
        font-size: 1.25rem;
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
      .tracking-tight {
        letter-spacing: -0.025em;
      }
      .italic {
        font-style: italic;
      }
      .block {
        display: block;
      }
      .mt-1 {
        margin-top: 0.25rem;
      }
      .mb-0\\.5 {
        margin-bottom: 0.125rem;
      }
      .shadow-sm {
        box-shadow: 0 1px 2px 0 rgba(0, 0, 0, 0.05);
      }
      .overflow-hidden {
        overflow: hidden;
      }
      .opacity-70 {
        opacity: 0.7;
      }
    `,
  ],
})
export class AuditDetailViewComponent {
  readonly audit = input.required<AuditDetail>();
  readonly close = output<void>();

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
