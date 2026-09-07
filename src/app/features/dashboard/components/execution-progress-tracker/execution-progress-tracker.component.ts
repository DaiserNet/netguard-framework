import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { ExecutionStatus, ExecutionTimelineStep } from '../../models/execution.model';

@Component({
  selector: 'app-execution-progress-tracker',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="progress-tracker bg-white p-5 rounded-lg border border-slate-200 shadow-sm">
      <div class="flex items-center justify-between gap-2 pb-3 mb-4 border-b border-slate-100">
        <div>
          <h3 class="text-sm font-bold text-slate-900">Ciclo de Ejecución en Tiempo Real</h3>
          <p class="text-[11px] text-slate-500">
            Supervisión del despacho REST &rarr; MQTT y telemetría de respuesta
          </p>
        </div>

        @if (currentStatus(); as status) {
          <span
            class="px-2.5 py-1 rounded-full text-xs font-bold tracking-wide uppercase"
            [class]="statusBadgeClass(status)"
          >
            Estado: {{ status }}
          </span>
        } @else {
          <span class="text-xs text-slate-400 italic">En espera de orden...</span>
        }
      </div>

      <!-- Stepper Line -->
      <div class="grid grid-cols-1 md:grid-cols-4 gap-3">
        @for (step of timeline(); track step.status; let idx = $index) {
          <div
            class="step-item p-3 rounded border transition-all"
            [class.step-completed]="step.isCompleted"
            [class.step-current]="step.isCurrent && !step.isFailed"
            [class.step-failed]="step.isFailed"
            [class.step-pending]="!step.isCompleted && !step.isCurrent && !step.isFailed"
          >
            <div class="flex items-center gap-2 mb-1.5">
              <span
                class="w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold"
                [class.badge-completed]="step.isCompleted"
                [class.badge-current]="step.isCurrent && !step.isFailed"
                [class.badge-failed]="step.isFailed"
                [class.badge-pending]="!step.isCompleted && !step.isCurrent && !step.isFailed"
              >
                @if (step.isCompleted) {
                  &check;
                } @else if (step.isFailed) {
                  &times;
                } @else {
                  {{ idx + 1 }}
                }
              </span>

              <span class="font-bold text-xs font-mono uppercase tracking-wider">
                {{ step.label }}
              </span>

              @if (step.isCurrent && !step.isFailed && step.status !== 'COMPLETED') {
                <span class="w-2 h-2 rounded-full bg-blue-500 animate-ping ml-auto"></span>
              }
            </div>

            <p class="text-[11px] text-slate-500 leading-tight">
              {{ step.description }}
            </p>

            @if (step.timestamp) {
              <span class="text-[10px] text-slate-400 font-mono mt-2 block">
                {{ formatTime(step.timestamp) }}
              </span>
            }
          </div>
        }
      </div>
    </div>
  `,
  styles: [
    `
      .progress-tracker {
        font-family: inherit;
      }
      .flex {
        display: flex;
      }
      .items-center {
        align-items: center;
      }
      .justify-center {
        justify-content: center;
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
      .grid {
        display: grid;
      }
      .grid-cols-1 {
        grid-template-columns: repeat(1, minmax(0, 1fr));
      }
      @media (min-width: 768px) {
        .md\\:grid-cols-4 {
          grid-template-columns: repeat(4, minmax(0, 1fr));
        }
      }
      .p-5 {
        padding: 1.25rem;
      }
      .p-3 {
        padding: 0.75rem;
      }
      .pb-3 {
        padding-bottom: 0.75rem;
      }
      .px-2\\.5 {
        padding-left: 0.625rem;
        padding-right: 0.625rem;
      }
      .py-1 {
        padding-top: 0.25rem;
        padding-bottom: 0.25rem;
      }
      .mb-1\\.5 {
        margin-bottom: 0.375rem;
      }
      .mb-4 {
        margin-bottom: 1rem;
      }
      .mt-2 {
        margin-top: 0.5rem;
      }
      .ml-auto {
        margin-left: auto;
      }
      .w-5 {
        width: 1.25rem;
      }
      .h-5 {
        height: 1.25rem;
      }
      .w-2 {
        width: 0.5rem;
      }
      .h-2 {
        height: 0.5rem;
      }
      .rounded {
        border-radius: 0.25rem;
      }
      .rounded-lg {
        border-radius: 0.5rem;
      }
      .rounded-full {
        border-radius: 9999px;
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
      .border-slate-100 {
        border-color: #f1f5f9;
      }
      .bg-white {
        background-color: #ffffff;
      }
      .bg-blue-500 {
        background-color: #3b82f6;
      }
      .text-xs {
        font-size: 0.75rem;
      }
      .text-sm {
        font-size: 0.875rem;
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
      .tracking-wide {
        letter-spacing: 0.025em;
      }
      .tracking-wider {
        letter-spacing: 0.05em;
      }
      .uppercase {
        text-transform: uppercase;
      }
      .block {
        display: block;
      }
      .shadow-sm {
        box-shadow: 0 1px 2px 0 rgba(0, 0, 0, 0.05);
      }

      /* Step Card Variants */
      .step-completed {
        background-color: #f0fdf4;
        border-color: #bbf7d0;
        color: #166534;
      }
      .badge-completed {
        background-color: #16a34a;
        color: #ffffff;
      }

      .step-current {
        background-color: #eff6ff;
        border-color: #93c5fd;
        color: #1e40af;
        box-shadow: 0 0 0 2px rgba(59, 130, 246, 0.2);
      }
      .badge-current {
        background-color: #2563eb;
        color: #ffffff;
      }

      .step-failed {
        background-color: #fef2f2;
        border-color: #fecaca;
        color: #991b1b;
      }
      .badge-failed {
        background-color: #dc2626;
        color: #ffffff;
      }

      .step-pending {
        background-color: #f8fafc;
        border-color: #e2e8f0;
        color: #64748b;
      }
      .badge-pending {
        background-color: #cbd5e1;
        color: #475569;
      }

      /* Status Badges */
      .badge-sent {
        background-color: #e0f2fe;
        color: #0369a1;
      }
      .badge-running {
        background-color: #eff6ff;
        color: #1d4ed8;
      }
      .badge-completed-status {
        background-color: #dcfce7;
        color: #15803d;
      }
      .badge-error-status {
        background-color: #fee2e2;
        color: #b91c1c;
      }

      @keyframes ping {
        75%,
        100% {
          transform: scale(2);
          opacity: 0;
        }
      }
      .animate-ping {
        animation: ping 1s cubic-bezier(0, 0, 0.2, 1) infinite;
      }
    `,
  ],
})
export class ExecutionProgressTrackerComponent {
  readonly timeline = input.required<ExecutionTimelineStep[]>();
  readonly currentStatus = input<ExecutionStatus | null>(null);

  statusBadgeClass(status: ExecutionStatus): string {
    switch (status) {
      case 'SENT':
      case 'RECEIVED':
        return 'badge-sent';
      case 'RUNNING':
        return 'badge-running';
      case 'COMPLETED':
        return 'badge-completed-status';
      case 'ERROR':
        return 'badge-error-status';
      default:
        return 'badge-sent';
    }
  }

  formatTime(iso: string): string {
    try {
      const d = new Date(iso);
      return d.toLocaleTimeString();
    } catch {
      return iso;
    }
  }
}
