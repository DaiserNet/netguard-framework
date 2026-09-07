import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { TimeAgoPipe } from '../../../../shared/pipes/time-ago.pipe';
import { ExpectedResult, TestCase, TestVector } from '../../models/test-case.model';

@Component({
  selector: 'app-test-case-card',
  standalone: true,
  imports: [TimeAgoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="test-case-card">
      <!-- Top Badges -->
      <div class="card-header-row">
        <span class="badge font-mono" [class]="vectorBadgeClass(testCase().vector)">
          {{ testCase().vector }}
        </span>

        <span class="badge-pill font-bold" [class]="expectedBadgeClass(testCase().expectedResult)">
          Exp: {{ testCase().expectedResult }}
        </span>
      </div>

      <!-- Route Flow: Source -> Target -->
      <div class="route-box">
        <div class="route-col">
          <span class="route-label">ORIGEN</span>
          <span class="route-val font-mono">{{ testCase().sourceNodeId }}</span>
        </div>

        <div class="route-arrow" aria-hidden="true">&rarr;</div>

        <div class="route-col text-right">
          <span class="route-label">OBJETIVO</span>
          <span class="route-val font-mono">{{ testCase().targetId }}</span>
        </div>
      </div>

      <!-- Protocol & Port Details -->
      <div class="details-row">
        <div class="protocol-wrap">
          <span class="label-dim">Protocolo:</span>
          <span class="font-mono uppercase font-bold text-slate-700">{{ testCase().protocol }}</span>
          @if (testCase().port) {
            <span class="font-mono text-slate-500">:{{ testCase().port }}</span>
          }
        </div>

        <div class="id-tag font-mono">
          ID: {{ testCase().id.slice(0, 8) }}...
        </div>
      </div>

      <!-- Footer: Audit ID & Timestamp -->
      <div class="card-footer-row">
        <span>Auditoría: <strong class="text-slate-700 font-mono">{{ testCase().auditId }}</strong></span>
        <span>{{ testCase().createdAt | timeAgo }}</span>
      </div>
    </div>
  `,
  styles: [
    `
      .test-case-card {
        font-family: inherit;
        background: #ffffff;
        border: 1px solid #e2e8f0;
        border-radius: 0.625rem;
        padding: 1rem;
        box-shadow: 0 1px 3px 0 rgba(15, 23, 42, 0.05);
        font-size: 0.75rem;
        display: flex;
        flex-direction: column;
        gap: 0.75rem;
        transition: transform 0.2s ease, box-shadow 0.2s ease, border-color 0.2s ease;
        &:hover {
          transform: translateY(-2px);
          box-shadow: 0 8px 16px -4px rgba(15, 23, 42, 0.08);
          border-color: #cbd5e1;
        }
      }
      .card-header-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 0.5rem;
      }
      .badge {
        padding: 0.2rem 0.5rem;
        border-radius: 0.25rem;
        font-size: 0.625rem;
        font-weight: 700;
        letter-spacing: 0.04em;
        text-transform: uppercase;
      }
      .badge-pill {
        padding: 0.2rem 0.55rem;
        border-radius: 9999px;
        font-size: 0.625rem;
        letter-spacing: 0.02em;
        text-transform: uppercase;
      }
      .route-box {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 0.5rem;
        padding: 0.625rem 0.75rem;
        background: #f8fafc;
        border: 1px solid #f1f5f9;
        border-radius: 0.375rem;
      }
      .route-col {
        display: flex;
        flex-direction: column;
        min-width: 0;
      }
      .text-right { text-align: right; }
      .route-label {
        font-size: 0.5625rem;
        font-weight: 600;
        color: #94a3b8;
        letter-spacing: 0.05em;
      }
      .route-val {
        font-size: 0.75rem;
        font-weight: 600;
        color: #0f172a;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .route-arrow {
        color: #94a3b8;
        font-weight: 700;
        font-size: 0.875rem;
        flex-shrink: 0;
      }
      .details-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        color: #475569;
      }
      .protocol-wrap {
        display: flex;
        align-items: center;
        gap: 0.35rem;
      }
      .label-dim { color: #94a3b8; font-weight: 500; }
      .font-mono {
        font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      }
      .font-bold { font-weight: 700; }
      .uppercase { text-transform: uppercase; }
      .text-slate-700 { color: #334155; }
      .text-slate-500 { color: #64748b; }
      .id-tag {
        font-size: 0.625rem;
        color: #94a3b8;
      }
      .card-footer-row {
        padding-top: 0.5rem;
        border-top: 1px solid #f1f5f9;
        display: flex;
        align-items: center;
        justify-content: space-between;
        font-size: 0.6875rem;
        color: #94a3b8;
      }

      /* Vector badge styles */
      .vec-connectivity {
        background-color: #eff6ff;
        color: #1d4ed8;
        border: 1px solid #bfdbfe;
      }
      .vec-recon {
        background-color: #faf5ff;
        color: #7e22ce;
        border: 1px solid #e9d5ff;
      }
      .vec-hid {
        background-color: #fff7ed;
        color: #c2410c;
        border: 1px solid #fed7aa;
      }

      /* Expected result badge styles */
      .exp-allowed {
        background-color: #ecfdf5;
        color: #047857;
        border: 1px solid #a7f3d0;
      }
      .exp-blocked {
        background-color: #fffbeb;
        color: #b45309;
        border: 1px solid #fde68a;
      }
      .exp-unreachable {
        background-color: #f1f5f9;
        color: #475569;
        border: 1px solid #cbd5e1;
      }
    `,
  ],
})
export class TestCaseCardComponent {
  readonly testCase = input.required<TestCase>();

  vectorBadgeClass(vector: TestVector): string {
    switch (vector) {
      case 'CONNECTIVITY':
        return 'vec-connectivity';
      case 'RECONNAISSANCE':
        return 'vec-recon';
      case 'HID':
        return 'vec-hid';
      default:
        return 'vec-connectivity';
    }
  }

  expectedBadgeClass(expected: ExpectedResult): string {
    switch (expected) {
      case 'ALLOWED':
        return 'exp-allowed';
      case 'BLOCKED':
        return 'exp-blocked';
      case 'UNREACHABLE':
        return 'exp-unreachable';
      default:
        return 'exp-blocked';
    }
  }
}
