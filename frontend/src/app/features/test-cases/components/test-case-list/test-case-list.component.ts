import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IconComponent } from '../../../../shared/components/icon/icon.component';
import { TestCase, TestVector } from '../../models/test-case.model';
import { TestCaseCardComponent } from '../test-case-card/test-case-card.component';

export type VectorFilter = 'ALL' | TestVector;

@Component({
  selector: 'app-test-case-list',
  standalone: true,
  imports: [FormsModule, IconComponent, TestCaseCardComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './test-case-list.component.html',
  styleUrl: './test-case-list.component.scss',
})
export class TestCaseListComponent {
  readonly testCases = input.required<TestCase[]>();
  readonly isLoading = input(false);
  readonly hasError = input(false);

  readonly searchTerm = signal('');
  readonly selectedVector = signal<VectorFilter>('ALL');
  readonly hasFilters = computed(() => !!this.searchTerm().trim() || this.selectedVector() !== 'ALL');

  resetFilters(): void {
    this.searchTerm.set('');
    this.selectedVector.set('ALL');
  }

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
