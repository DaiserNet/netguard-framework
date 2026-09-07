import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
  output,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Esp32Node, NodeStatus } from '../../models/node.model';
import { NodeCardComponent } from '../node-card/node-card.component';

export type FilterStatus = 'ALL' | NodeStatus;

@Component({
  selector: 'app-node-list',
  standalone: true,
  imports: [FormsModule, NodeCardComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="node-list-container space-y-4">
      <!-- Toolbar / Filters -->
      <div class="flex flex-wrap items-center justify-between gap-3 p-3 bg-white rounded-lg border border-slate-200">
        <!-- Search bar -->
        <div class="flex-1 min-w-[200px]">
          <input
            type="text"
            placeholder="Buscar por ID, IP o segmento..."
            [ngModel]="searchTerm()"
            (ngModelChange)="searchTerm.set($event)"
            class="w-full px-3 py-1.5 text-sm border border-slate-300 rounded focus:outline-none focus:border-blue-500"
          />
        </div>

        <!-- Filter tabs -->
        <div class="flex items-center gap-1">
          @for (filter of filterOptions; track filter.value) {
            <button
              type="button"
              (click)="selectedFilter.set(filter.value)"
              class="px-2.5 py-1 text-xs font-medium rounded transition-colors"
              [class.active-filter]="selectedFilter() === filter.value"
              [class.inactive-filter]="selectedFilter() !== filter.value"
            >
              {{ filter.label }}
            </button>
          }
        </div>
      </div>

      <!-- Grid of Nodes -->
      @if (filteredNodes().length > 0) {
        <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          @for (node of filteredNodes(); track node.nodeId) {
            <app-node-card
              [node]="node"
              [isSelected]="selectedNodeId() === node.nodeId"
              (selectNode)="selectNode.emit($event)"
            />
          }
        </div>
      } @else {
        <div class="p-8 text-center bg-white rounded-lg border border-slate-200 text-slate-500">
          <p class="text-sm">No se encontraron nodos ESP32 con los criterios seleccionados.</p>
        </div>
      }
    </div>
  `,
  styles: [
    `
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
      .py-1\\.5,
      .py-1 {
        padding-top: 0.25rem;
        padding-bottom: 0.25rem;
      }
      .px-2\\.5 {
        padding-left: 0.625rem;
        padding-right: 0.625rem;
      }
      .text-center {
        text-align: center;
      }
      .w-full {
        width: 100%;
      }
      .min-w-\\[200px\\] {
        min-width: 200px;
      }
      .rounded-lg {
        border-radius: 0.5rem;
      }
      .rounded {
        border-radius: 0.25rem;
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
      .text-sm {
        font-size: 0.875rem;
      }
      .font-medium {
        font-weight: 500;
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
export class NodeListComponent {
  readonly nodes = input.required<Esp32Node[]>();
  readonly selectedNodeId = input<string | null>(null);
  readonly selectNode = output<string>();

  readonly searchTerm = signal('');
  readonly selectedFilter = signal<FilterStatus>('ALL');

  readonly filterOptions: { label: string; value: FilterStatus }[] = [
    { label: 'Todos', value: 'ALL' },
    { label: 'Activos', value: 'ACTIVE' },
    { label: 'Ejecutando', value: 'EXECUTING' },
    { label: 'Inactivos', value: 'INACTIVE' },
    { label: 'Error', value: 'ERROR' },
  ];

  readonly filteredNodes = computed(() => {
    const term = this.searchTerm().toLowerCase().trim();
    const filter = this.selectedFilter();

    return this.nodes().filter((node) => {
      const matchesFilter = filter === 'ALL' || node.status === filter;
      if (!matchesFilter) return false;

      if (!term) return true;

      return (
        node.nodeId.toLowerCase().includes(term) ||
        node.ip.toLowerCase().includes(term) ||
        node.logicalSegment.toLowerCase().includes(term)
      );
    });
  });
}
