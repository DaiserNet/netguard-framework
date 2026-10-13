import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { TimeAgoPipe } from '../../../../shared/pipes/time-ago.pipe';
import { ExpectedResult, TestCase, TestVector } from '../../models/test-case.model';

@Component({
  selector: 'app-test-case-card',
  standalone: true,
  imports: [TimeAgoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './test-case-card.component.html',
  styleUrl: './test-case-card.component.scss',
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
