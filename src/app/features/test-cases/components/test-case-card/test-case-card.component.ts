import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { TimeAgoPipe } from '../../../../shared/pipes/time-ago.pipe';
import { ExpectedResult, TestCase, TestVector } from '../../models/test-case.model';

@Component({
  selector: 'app-test-case-card',
  standalone: true,
  imports: [TimeAgoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="test-case-card p-4 bg-white rounded-lg border border-slate-200 shadow-sm text-xs">
      <!-- Top Badges -->
      <div class="flex items-center justify-between gap-2 mb-3">
        <span class="px-2 py-0.5 rounded text-[10px] font-bold tracking-wider uppercase font-mono" [class]="vectorBadgeClass(testCase().vector)">
          {{ testCase().vector }}
        </span>

        <span class="px-2 py-0.5 rounded-full text-[10px] font-bold tracking-wide uppercase" [class]="expectedBadgeClass(testCase().expectedResult)">
          Exp: {{ testCase().expectedResult }}
        </span>
      </div>

      <!-- Route Flow: Source -> Target -->
      <div class="flex items-center justify-between gap-2 p-2.5 bg-slate-50 rounded border border-slate-100 mb-3">
        <div class="flex-1">
          <span class="text-[10px] text-slate-400 block font-medium">ORIGEN</span>
          <span class="font-mono font-semibold text-slate-800">{{ testCase().sourceNodeId }}</span>
        </div>

        <span class="text-slate-300 font-bold">&rarr;</span>

        <div class="flex-1 text-right">
          <span class="text-[10px] text-slate-400 block font-medium">OBJETIVO</span>
          <span class="font-mono font-semibold text-slate-800">{{ testCase().targetId }}</span>
        </div>
      </div>

      <!-- Protocol & Port Details -->
      <div class="flex items-center justify-between text-slate-600 mb-2">
        <div class="flex items-center gap-1.5">
          <span class="text-slate-400 font-medium">Protocolo:</span>
          <span class="font-mono font-semibold text-slate-700 uppercase">{{ testCase().protocol }}</span>
          @if (testCase().port) {
            <span class="font-mono text-slate-500">:{{ testCase().port }}</span>
          }
        </div>

        <div class="text-[10px] text-slate-400 font-mono">
          ID: {{ testCase().id.slice(0, 8) }}...
        </div>
      </div>

      <!-- Footer: Creation Time -->
      <div class="pt-2 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-400">
        <span>Auditoría: <strong class="text-slate-600">{{ testCase().auditId }}</strong></span>
        <span>{{ testCase().createdAt | timeAgo }}</span>
      </div>
    </div>
  `,
  styles: [
    `
      .test-case-card {
        font-family: inherit;
      }
      .flex {
        display: flex;
      }
      .flex-1 {
        flex: 1 1 0%;
      }
      .items-center {
        align-items: center;
      }
      .justify-between {
        justify-content: space-between;
      }
      .text-right {
        text-align: right;
      }
      .gap-1\\.5 {
        gap: 0.375rem;
      }
      .gap-2 {
        gap: 0.5rem;
      }
      .p-4 {
        padding: 1rem;
      }
      .p-2\\.5 {
        padding: 0.625rem;
      }
      .pt-2 {
        padding-top: 0.5rem;
      }
      .px-2 {
        padding-left: 0.5rem;
        padding-right: 0.5rem;
      }
      .py-0\\.5 {
        padding-top: 0.125rem;
        padding-bottom: 0.125rem;
      }
      .mb-2 {
        margin-bottom: 0.5rem;
      }
      .mb-3 {
        margin-bottom: 0.75rem;
      }
      .block {
        display: block;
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
      .border-t {
        border-top-width: 1px;
        border-top-style: solid;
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
      .bg-slate-50 {
        background-color: #f8fafc;
      }
      .text-xs {
        font-size: 0.75rem;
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
      .font-semibold {
        font-weight: 600;
      }
      .font-bold {
        font-weight: 700;
      }
      .font-medium {
        font-weight: 500;
      }
      .uppercase {
        text-transform: uppercase;
      }
      .tracking-wider {
        letter-spacing: 0.05em;
      }
      .tracking-wide {
        letter-spacing: 0.025em;
      }
      .shadow-sm {
        box-shadow: 0 1px 2px 0 rgba(0, 0, 0, 0.05);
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
      .text-slate-300 {
        color: #cbd5e1;
      }

      /* Vector badge classes */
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

      /* Expected result badge classes */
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
