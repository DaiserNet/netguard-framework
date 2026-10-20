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
      class="event-card"
      [class]="cardContainerClass()"
      [attr.data-execution-id]="record().executionId"
      [attr.data-evaluation]="record().evaluation || 'PENDING'"
    >
      <!-- Top Row: Evaluation Badge + Status + Timestamp -->
      <div class="card-header">
        <div class="header-left">
          <app-evaluation-badge [evaluation]="record().evaluation" size="sm" />
          <span class="status-chip">
            <span class="status-dot"></span>
            {{ record().executionStatus }}
          </span>
          <span class="execution-id font-mono">
            #{{ record().executionId }}
          </span>
        </div>

        <div class="header-right">
          <svg class="time-icon" viewBox="0 0 20 20" fill="currentColor">
            <path fill-rule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm1-12a1 1 0 10-2 0v4a1 1 0 00.293.707l2.828 2.829a1 1 0 101.415-1.415L11 9.586V6z" clip-rule="evenodd" />
          </svg>
          <span class="time-label font-mono" [title]="record().timestamp">
            {{ record().timestamp | timeAgo }}
          </span>
        </div>
      </div>

      <!-- Center Row: Node Path & Flow -->
      <div class="route-section">
        <div class="route-flow">
          <!-- Origin Node -->
          <div class="node-badge origin">
            <svg class="node-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <rect x="4" y="4" width="16" height="16" rx="2" />
              <rect x="9" y="9" width="6" height="6" />
              <path d="M9 1v3M15 1v3M9 20v3M15 20v3M20 9h3M20 14h3M1 9h3M1 14h3" />
            </svg>
            <span class="node-label">ORIGEN:</span>
            <span class="node-id">{{ record().sourceNodeId || record().nodeId }}</span>
          </div>

          <!-- Flow Arrow -->
          <div class="flow-arrow">
            <svg class="arrow-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path stroke-linecap="round" stroke-linejoin="round" d="M14 5l7 7m0 0l-7 7m7-7H3" />
            </svg>
          </div>

          <!-- Target Node -->
          <div class="node-badge destination">
            <svg class="node-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <rect x="2" y="2" width="20" height="8" rx="2" />
              <rect x="2" y="14" width="20" height="8" rx="2" />
              <line x1="6" y1="6" x2="6.01" y2="6" />
              <line x1="6" y1="18" x2="6.01" y2="18" />
            </svg>
            <span class="node-label">DESTINO:</span>
            <span class="node-id">{{ record().targetId }}</span>
          </div>
        </div>

        <!-- Audit & Test Case Identifiers -->
        <div class="identifiers-group font-mono">
          <span class="id-pill">
            <span class="pill-prefix">Audit:</span> {{ record().auditId }}
          </span>
          <span class="id-pill">
            <span class="pill-prefix">TC:</span> {{ record().testCaseId }}
          </span>
        </div>
      </div>

      <!-- Expected vs Observed Comparison Grid -->
      <div class="comparison-grid">
        <!-- Expected Block -->
        <div class="comparison-card expected-box">
          <div class="card-caption">
            <svg class="caption-icon" viewBox="0 0 20 20" fill="currentColor">
              <path fill-rule="evenodd" d="M4 4a2 2 0 012-2h4.586A2 2 0 0112 2.586L15.414 6A2 2 0 0116 7.414V16a2 2 0 01-2 2H6a2 2 0 01-2-2V4z" clip-rule="evenodd" />
            </svg>
            <span>Esperado (Baseline)</span>
          </div>
          @if (record().expectedResult; as exp) {
            <div class="result-row font-mono">
              <span class="result-text">Resultado:</span>
              <span class="result-badge" [class]="resultClass(exp)">
                {{ exp }}
              </span>
            </div>
          } @else {
            <span class="result-empty">No especificado</span>
          }
        </div>

        <!-- Observed Block -->
        <div
          class="comparison-card observed-box"
          [class.observed-pass]="record().evaluation === 'PASS'"
          [class.observed-fail]="record().evaluation === 'FAIL'"
          [class.observed-error]="record().evaluation === 'ERROR'"
        >
          <div class="card-caption">
            <svg class="caption-icon" viewBox="0 0 20 20" fill="currentColor">
              <path fill-rule="evenodd" d="M11.3 1.046A1 1 0 0112 2v5h4a1 1 0 01.82 1.573l-7 10A1 1 0 018 18v-5H4a1 1 0 01-.82-1.573l7-10a1 1 0 011.12-.38z" clip-rule="evenodd" />
            </svg>
            <span>Observado (Telemetría ESP32)</span>
          </div>
          @if (record().observedResult; as obs) {
            <div class="result-row font-mono">
              <span class="result-text">Resultado:</span>
              <span class="result-badge" [class]="resultClass(obs)">
                {{ obs }}
              </span>
            </div>
          } @else {
            <span class="result-empty">A la espera de telemetría...</span>
          }
        </div>
      </div>

      <!-- Evaluation Alert Banner for FAIL (Security Alert) -->
      @if (record().evaluation === 'FAIL') {
        <div class="security-alert-banner border-rose-200">
          <div class="alert-icon-wrap">
            <svg class="alert-svg" viewBox="0 0 20 20" fill="currentColor">
              <path fill-rule="evenodd" d="M8.257 3.099c.765-1.36 2.722-1.36 3.486 0l5.58 9.92c.75 1.334-.213 2.98-1.742 2.98H4.42c-1.53 0-2.493-1.646-1.743-2.98l5.58-9.92zM11 13a1 1 0 11-2 0 1 1 0 012 0zm-1-8a1 1 0 00-1 1v3a1 1 0 002 0V6a1 1 0 00-1-1z" clip-rule="evenodd" />
            </svg>
          </div>
          <div class="alert-content">
            <span class="alert-title">Discrepancia detectada:</span>
            <span class="alert-msg"> El resultado observado difiere del comportamiento esperado de contención.</span>
          </div>
        </div>
      }
    </article>
  `,
  styles: [
    `
      .event-card {
        background-color: #ffffff;
        border-radius: 0.75rem;
        border: 1px solid #e2e8f0;
        border-left: 4px solid #94a3b8;
        padding: 1rem;
        display: flex;
        flex-direction: column;
        gap: 0.75rem;
        box-shadow: 0 1px 3px rgba(0, 0, 0, 0.04);
        transition: all 0.2s ease;
        &:hover { box-shadow: 0 4px 12px rgba(0, 0, 0, 0.07); }
      }

      .card-pass { border-color: #e2e8f0; border-left-color: #10b981; }
      .card-fail { border-color: #fecaca; border-left-color: #ef4444; background-color: #fffbfb; }
      .card-error { border-color: #fed7aa; border-left-color: #f59e0b; }
      .card-pending { border-left-color: #94a3b8; }

      .card-header, .route-section {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 0.5rem;
      }
      .card-header {
        padding-bottom: 0.625rem;
        border-bottom: 1px solid #f1f5f9;
      }

      .header-left, .header-right, .route-flow, .identifiers-group {
        display: flex;
        align-items: center;
        gap: 0.5rem;
      }

      .status-chip {
        display: inline-flex;
        align-items: center;
        gap: 0.35rem;
        font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
        font-size: 0.6875rem;
        font-weight: 600;
        padding: 0.125rem 0.5rem;
        border-radius: 0.25rem;
        background-color: #f1f5f9;
        color: #334155;
      }

      .status-dot {
        width: 6px;
        height: 6px;
        border-radius: 50%;
        background-color: #0284c7;
      }

      .execution-id { font-size: 0.6875rem; color: #94a3b8; }
      .time-icon { width: 0.8125rem; height: 0.8125rem; color: #94a3b8; }
      .time-label { font-size: 0.6875rem; color: #64748b; }

      .node-badge {
        display: inline-flex;
        align-items: center;
        gap: 0.35rem;
        padding: 0.25rem 0.5rem;
        border-radius: 0.375rem;
        background-color: #f8fafc;
        border: 1px solid #e2e8f0;
        font-size: 0.75rem;
        font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
        .node-icon { width: 0.8125rem; height: 0.8125rem; color: #64748b; }
        .node-label { font-size: 0.625rem; font-weight: 700; color: #94a3b8; }
        .node-id { font-weight: 600; color: #0f172a; }
      }

      .flow-arrow {
        display: flex;
        align-items: center;
        color: #94a3b8;
        .arrow-svg { width: 0.875rem; height: 0.875rem; }
      }

      .id-pill {
        display: inline-flex;
        gap: 0.25rem;
        padding: 0.2rem 0.5rem;
        background-color: #ffffff;
        border: 1px solid #e2e8f0;
        border-radius: 0.25rem;
        font-size: 0.6875rem;
        color: #334155;
        .pill-prefix { color: #94a3b8; }
      }

      .comparison-grid {
        display: grid;
        grid-template-columns: 1fr;
        gap: 0.625rem;
        @media (min-width: 640px) { grid-template-columns: 1fr 1fr; }
      }

      .comparison-card {
        padding: 0.625rem 0.75rem;
        border-radius: 0.375rem;
        border: 1px solid #e2e8f0;
        background-color: #f8fafc;
        display: flex;
        flex-direction: column;
        gap: 0.25rem;
      }

      .card-caption {
        display: flex;
        align-items: center;
        gap: 0.35rem;
        font-size: 0.6875rem;
        font-weight: 700;
        text-transform: uppercase;
        color: #64748b;
        .caption-icon { width: 0.75rem; height: 0.75rem; }
      }

      .observed-pass {
        background-color: #f0fdf4;
        border-color: #bbf7d0;
        .card-caption { color: #15803d; }
      }

      .observed-fail {
        background-color: #fef2f2;
        border-color: #fecaca;
        .card-caption { color: #b91c1c; }
      }

      .observed-error {
        background-color: #fffbeb;
        border-color: #fde68a;
        .card-caption { color: #b45309; }
      }

      .result-row {
        display: flex;
        align-items: center;
        gap: 0.5rem;
        font-size: 0.75rem;
        .result-text { color: #64748b; }
      }

      .result-badge {
        font-weight: 700;
        padding: 0.125rem 0.375rem;
        border-radius: 0.25rem;
        border: 1px solid transparent;
        font-size: 0.6875rem;
      }

      .result-allowed { background: #ecfdf5; color: #047857; border-color: #a7f3d0; }
      .result-blocked { background: #fef2f2; color: #b91c1c; border-color: #fca5a5; }
      .result-unreachable { background: #f1f5f9; color: #475569; border-color: #cbd5e1; }
      .result-empty { font-size: 0.75rem; font-style: italic; color: #94a3b8; }

      .security-alert-banner {
        display: flex;
        align-items: center;
        gap: 0.5rem;
        padding: 0.5rem 0.75rem;
        background-color: #fef2f2;
        border: 1px solid #fca5a5;
        border-radius: 0.375rem;
        font-size: 0.75rem;
        color: #991b1b;
        .alert-icon-wrap { display: flex; align-items: center; justify-content: center; flex-shrink: 0; }
        .alert-svg { width: 1rem; height: 1rem; color: #dc2626; }
        .alert-content { line-height: 1.4; }
        .alert-title { font-weight: 700; }
      }

      .font-mono {
        font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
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
