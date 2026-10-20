import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IconComponent } from '../../../../shared/components/icon/icon.component';
import { Esp32Node, NodeStatus } from '../../models/node.model';
import { NodeCardComponent } from '../node-card/node-card.component';

export type FilterStatus = 'ALL' | NodeStatus;

@Component({
  selector: 'app-node-list',
  standalone: true,
  imports: [FormsModule, IconComponent, NodeCardComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './node-list.component.html',
  styleUrl: './node-list.component.scss',
})
export class NodeListComponent {
  // Filters remain local; node selection is shared through the parent facade.
  readonly nodes = input.required<Esp32Node[]>();
  readonly selectedNodeId = input<string | null>(null);
  readonly isLoading = input(false);
  readonly loadFailed = input(false);
  readonly selectNode = output<string>();
  readonly searchTerm = signal('');
  readonly selectedFilter = signal<FilterStatus>('ALL');
  readonly hasFilters = computed(() => !!this.searchTerm().trim() || this.selectedFilter() !== 'ALL');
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
    return this.nodes().filter(node => {
      if (filter !== 'ALL' && node.status !== filter) return false;
      return !term || node.nodeId.toLowerCase().includes(term) || node.ip.toLowerCase().includes(term) || node.logicalSegment.toLowerCase().includes(term);
    });
  });

  resetFilters(): void {
    this.searchTerm.set('');
    this.selectedFilter.set('ALL');
  }
}
