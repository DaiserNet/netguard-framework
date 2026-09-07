import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TestCase, TestVector } from '../../models/test-case.model';
import { TestCaseCardComponent } from '../test-case-card/test-case-card.component';

export type VectorFilter = 'ALL' | TestVector;

@Component({
  selector: 'app-test-case-list',
  standalone: true,
  imports: [FormsModule, TestCaseCardComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="test-case-list space-y-4">
      <!-- Toolbar / Filters -->
      <div class="flex flex-wrap items-center justify-between gap-3 p-3 bg-white rounded-lg border border-slate-200 text-xs">
        <div class="flex-1 min-w-[200px]">
          <input
            type="text"
            placeholder="Buscar por auditoría, nodo, objetivo o protocolo..."
            [ngModel]="searchTerm()"
            (ngModelChange)="searchTerm.set($event)"
            class="w-full px-3 py-1.5 border border-slate-300 rounded focus:outline-none focus:border-blue-500 text-xs"
          />
        </div>

        <div class="flex items-center gap-1">
          @for (filter of filterOptions; track filter.value) {
            <button
              type="button"
              (click)="selectedVector.set(filter.value)"
              class="px-2.5 py-1 text-xs font-medium rounded transition-colors"
              [class.active-filter]="selectedVector() === filter.value"
              [class.inactive-filter]="selectedVector() !== filter.value"
            >
              {{ filter.label }}
            </button>
          }
        </div>
      </div>

      <!-- List Cards Grid -->
      @if (filteredCases().length > 0) {
        <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          @for (tc of filteredCases(); track tc.id) {
            <app-test-case-card [testCase]="tc" />
          }
        </div>
      } @else {
        <div class="p-8 text-center bg-white rounded-lg border border-slate-200 text-slate-500 text-xs">
          <p>No se encontraron casos de prueba registrados con los criterios seleccionados.</p>
        </div>
      }
    </div>
  `,
  styles: [
    `
      .test-case-list {
        font-family: inherit;
      }
      .space-y-4 > * + * {
        margin-top: 1rem;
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
      .gap-3 {
        gap: 0.75rem;
      }
      .gap-4 {
        gap: 1rem;
      }
      .p-3 {
        padding: 0.75rem;
      }
      .p-8 {
        padding: 2rem;
      }
      .px-3 {
        padding-left: 0.75rem;
        padding-right: 0.75rem;
      }
      .px-2\\.5 {
        padding-left: 0.625rem;
        padding-right: 0.625rem;
      }
      .py-1 {
        padding-top: 0.25rem;
        padding-bottom: 0.25rem;
      }
      .py-1\\.5 {
        padding-top: 0.375rem;
        padding-bottom: 0.375rem;
      }
      .w-full {
        width: 100%;
      }
      .min-w-\\[200px\\] {
        min-width: 200px;
      }
      .rounded {
        border-radius: 0.25rem;
      }
      .rounded-lg {
        border-radius: 0.5rem;
      }
      .border {
        border: 1px solid #e2e8f0;
      }
      .bg-white {
        background-color: #ffffff;
      }
      .text-xs {
        font-size: 0.75rem;
      }
      .text-center {
        text-align: center;
      }
      .text-slate-500 {
        color: #64748b;
      }
      .grid {
        display: grid;
      }
      .grid-cols-1 {
        grid-template-columns: repeat(1, minmax(0, 1fr));
      }
      @media (min-width: 768px) {
        .md\\:grid-cols-2 {
          grid-template-columns: repeat(2, minmax(0, 1fr));
        }
      }
      @media (min-width: 1024px) {
        .lg\\:grid-cols-3 {
          grid-template-columns: repeat(3, minmax(0, 1fr));
        }
      }
      .active-filter {
        background-color: #0f172a;
        color: #ffffff;
      }
      .inactive-filter {
        background-color: #f1f5f9;
        color: #475569;
      }
      .inactive-filter:hover {
        background-color: #e2e8f0;
      }
    `,
  ],
})
export class TestCaseListComponent {
  readonly testCases = input.required<TestCase[]>();

  readonly searchTerm = signal('');
  readonly selectedVector = signal<VectorFilter>('ALL');

  readonly filterOptions: { label: string; value: VectorFilter }[] = [
    { label: 'Todos', value: 'ALL' },
    { label: 'Conectividad', value: 'CONNECTIVITY' },
    { label: 'Reconocimiento', value: 'RECONNAISSANCE' },
    { label: 'HID', value: 'HID' },
  ];

  readonly filteredCases = computed(() => {
    const term = this.searchTerm().toLowerCase().trim();
    const vec = this.selectedVector();

    return this.testCases().filter((tc) => {
      const matchesVector = vec === 'ALL' || tc.vector === vec;
      if (!matchesVector) return false;

      if (!term) return true;

      return (
        tc.auditId.toLowerCase().includes(term) ||
        tc.sourceNodeId.toLowerCase().includes(term) ||
        tc.targetId.toLowerCase().includes(term) ||
        tc.protocol.toLowerCase().includes(term)
      );
    });
  });
}
