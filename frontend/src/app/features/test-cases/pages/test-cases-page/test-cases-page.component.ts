import { ChangeDetectionStrategy, Component, computed, inject, OnInit } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IconComponent } from '../../../../shared/components/icon/icon.component';
import { NodesFacade } from '../../../nodes/facades/nodes.facade';
import { TestCaseFormComponent } from '../../components/test-case-form/test-case-form.component';
import { TestCaseListComponent } from '../../components/test-case-list/test-case-list.component';
import { TestCasesFacade } from '../../facades/test-cases.facade';
import { CreateTestCaseRequest } from '../../models/test-case.model';

@Component({
  selector: 'app-test-cases-page',
  standalone: true,
  imports: [RouterLink, IconComponent, TestCaseFormComponent, TestCaseListComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './test-cases-page.component.html',
  styleUrl: './test-cases-page.component.scss',
})
export class TestCasesPageComponent implements OnInit {
  // Counts use the same catalog as the list, independent of its local filters.
  readonly testCasesFacade = inject(TestCasesFacade);
  readonly nodesFacade = inject(NodesFacade);
  readonly isRefreshing = computed(() => this.testCasesFacade.isLoading() || this.nodesFacade.isLoading());
  readonly connectivityCount = computed(() => this.testCasesFacade.testCases().filter(tc => tc.vector === 'CONNECTIVITY').length);
  readonly reconnaissanceCount = computed(() => this.testCasesFacade.testCases().filter(tc => tc.vector === 'RECONNAISSANCE').length);
  readonly hidCount = computed(() => this.testCasesFacade.testCases().filter(tc => tc.vector === 'HID').length);

  ngOnInit(): void { this.reload(); }
  reload(): void {
    this.nodesFacade.loadNodes();
    this.testCasesFacade.loadTestCases();
  }
  onFormSubmit(request: CreateTestCaseRequest): void {
    this.testCasesFacade.createTestCase(request).subscribe({
      error: () => {
        // TestCasesFacade registra el error y la plantilla lo muestra.
        // Aquí se consume para evitar un error de suscripción sin manejar.
      },
    });
  }
}
