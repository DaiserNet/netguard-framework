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
    <div class="test-case-list">
      <!-- Toolbar / Filters -->
      <div class="toolbar-card">
        <!-- Search Field -->
        <div class="search-wrap">
          <svg class="search-icon" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
            <path fill-rule="evenodd" d="M8 4a4 4 0 100 8 4 4 0 000-8zM2 8a6 6 0 1110.89 3.476l4.817 4.817a1 1 0 01-1.414 1.414l-4.816-4.816A6 6 0 012 8z" clip-rule="evenodd" />
          </svg>
          <input
            type="text"
            placeholder="Buscar por auditoría, nodo, objetivo o protocolo..."
            [ngModel]="searchTerm()"
            (ngModelChange)="searchTerm.set($event)"
            class="search-input"
          />
          @if (searchTerm()) {
            <button
              type="button"
              (click)="searchTerm.set('')"
              class="clear-btn"
              title="Limpiar búsqueda"
            >
              &times;
            </button>
          }
        </div>

        <!-- Filter Segmented Tabs -->
        <div class="filter-group">
          @for (filter of filterOptions; track filter.value) {
            <button
              type="button"
              (click)="selectedVector.set(filter.value)"
              class="filter-pill"
              [class.active-filter]="selectedVector() === filter.value"
              [class.inactive-filter]="selectedVector() !== filter.value"
            >
              {{ filter.label }}
            </button>
          }
        </div>
      </div>

      <!-- List Cards Grid or Empty State -->
      @if (filteredCases().length > 0) {
        <div class="cases-grid">
          @for (tc of filteredCases(); track tc.id) {
            <app-test-case-card [testCase]="tc" />
          }
        </div>
      } @else {
        <div class="empty-state-card">
          <div class="empty-icon-box" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
              <rect x="2" y="3" width="20" height="14" rx="2" ry="2"></rect>
              <line x1="8" y1="21" x2="16" y2="21"></line>
              <line x1="12" y1="17" x2="12" y2="21"></line>
              <path d="M7 8h10"></path>
              <path d="M7 12h6"></path>
            </svg>
          </div>
          <h4 class="empty-title">Sin casos de prueba</h4>
          <p class="empty-text">No se encontraron casos de prueba registrados con los criterios seleccionados.</p>
        </div>
      }
    </div>
  `,
  styles: [
    `
      .test-case-list {
        font-family: inherit;
        display: flex;
        flex-direction: column;
        gap: 1rem;
      }
      .toolbar-card {
        background: #ffffff;
        border: 1px solid #e2e8f0;
        border-radius: 0.75rem;
        padding: 0.75rem 1rem;
        box-shadow: 0 1px 3px 0 rgba(15, 23, 42, 0.05);
        display: flex;
        flex-direction: column;
        gap: 0.75rem;
        @media (min-width: 768px) {
          flex-direction: row;
          align-items: center;
          justify-content: space-between;
        }
      }
      .search-wrap {
        position: relative;
        display: flex;
        align-items: center;
        flex: 1;
        min-width: 0;
      }
      .search-icon {
        position: absolute;
        left: 0.75rem;
        width: 1rem;
        height: 1rem;
        color: #94a3b8;
        pointer-events: none;
      }
      .search-input {
        width: 100%;
        height: 2.25rem;
        padding: 0.4rem 2rem 0.4rem 2.25rem;
        font-size: 0.8125rem;
        color: #0f172a;
        background: #f8fafc;
        border: 1px solid #cbd5e1;
        border-radius: 0.5rem;
        box-sizing: border-box;
        transition: 0.15s ease;
        &::placeholder {
          color: #94a3b8;
          text-overflow: ellipsis;
        }
        &:focus {
          outline: none;
          background: #ffffff;
          border-color: #2563eb;
          box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.12);
        }
      }
      .clear-btn {
        position: absolute;
        right: 0.625rem;
        background: none;
        border: none;
        color: #94a3b8;
        font-size: 1.125rem;
        line-height: 1;
        cursor: pointer;
        &:hover { color: #0f172a; }
      }
      .filter-group {
        display: flex;
        align-items: center;
        gap: 0.35rem;
        flex-wrap: wrap;
        flex-shrink: 0;
      }
      .filter-pill {
        padding: 0.35rem 0.75rem;
        font-size: 0.75rem;
        font-weight: 600;
        border-radius: 0.375rem;
        border: 1px solid transparent;
        cursor: pointer;
        transition: all 0.15s ease;
      }
      .active-filter {
        background: #0f172a;
        color: #ffffff;
        box-shadow: 0 1px 2px rgba(15, 23, 42, 0.1);
      }
      .inactive-filter {
        background: #f1f5f9;
        color: #475569;
        border-color: #e2e8f0;
        &:hover {
          background: #e2e8f0;
          color: #0f172a;
        }
      }
      .cases-grid {
        display: grid;
        grid-template-columns: repeat(1, minmax(0, 1fr));
        gap: 1rem;
        @media (min-width: 640px) {
          grid-template-columns: repeat(2, minmax(0, 1fr));
        }
      }
      .empty-state-card {
        background: #ffffff;
        border: 1px solid #e2e8f0;
        border-radius: 0.75rem;
        padding: 3rem 1.5rem;
        text-align: center;
        display: flex;
        flex-direction: column;
        align-items: center;
        box-shadow: 0 1px 3px 0 rgba(15, 23, 42, 0.03);
      }
      .empty-icon-box {
        width: 3.5rem;
        height: 3.5rem;
        border-radius: 50%;
        background: #f8fafc;
        border: 1px solid #e2e8f0;
        color: #94a3b8;
        display: grid;
        place-items: center;
        margin-bottom: 1rem;
        svg { width: 1.75rem; height: 1.75rem; }
      }
      .empty-title {
        margin: 0;
        font-size: 0.9375rem;
        font-weight: 700;
        color: #334155;
      }
      .empty-text {
        margin: 0.35rem 0 0;
        font-size: 0.75rem;
        color: #64748b;
        max-width: 24rem;
        line-height: 1.4;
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
