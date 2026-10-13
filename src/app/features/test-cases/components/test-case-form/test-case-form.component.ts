import {
  ChangeDetectionStrategy,
  Component,
  effect,
  inject,
  input,
  OnInit,
  output,
} from '@angular/core';
import {
  FormBuilder,
  FormGroup,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { toSignal } from '@angular/core/rxjs-interop';
import { Esp32Node } from '../../../nodes/models/node.model';
import {
  CreateTestCaseRequest,
  ExpectedResult,
  TestVector,
} from '../../models/test-case.model';

@Component({
  selector: 'app-test-case-form',
  standalone: true,
  imports: [ReactiveFormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './test-case-form.component.html',
  styleUrl: './test-case-form.component.scss',
})
export class TestCaseFormComponent implements OnInit {
  private readonly fb = inject(FormBuilder);

  readonly availableNodes = input<Esp32Node[]>([]);
  readonly isSubmitting = input<boolean>(false);
  readonly nodesLoading = input(false);
  readonly nodesError = input<string | null>(null);
  readonly initialAuditId = input<string>('audit-01');
  readonly initialSourceNodeId = input<string | null>(null);
  readonly initialTargetId = input<string | null>(null);

  readonly formSubmit = output<CreateTestCaseRequest>();

  readonly form: FormGroup = this.fb.group({
    auditId: ['', [Validators.required, Validators.maxLength(100)]],
    sourceNodeId: ['', [Validators.required, Validators.maxLength(50)]],
    vector: ['CONNECTIVITY', [Validators.required]],
    targetId: ['', [Validators.required, Validators.maxLength(100)]],
    protocol: ['TCP', [Validators.required, Validators.maxLength(50)]],
    port: [null, [Validators.required, Validators.min(1), Validators.max(65535)]],
    expectedResult: ['BLOCKED', [Validators.required]],
  });
  readonly formStatus = toSignal(this.form.statusChanges, { initialValue: this.form.status });

  constructor() {
    // Effect to update pre-filled values when inputs change
    effect(() => {
      const audit = this.initialAuditId();
      if (audit && !this.form.get('auditId')?.dirty) {
        this.form.patchValue({ auditId: audit });
      }

      const src = this.initialSourceNodeId();
      if (src && !this.form.get('sourceNodeId')?.dirty) {
        this.form.patchValue({ sourceNodeId: src });
      }

      const target = this.initialTargetId();
      if (target && !this.form.get('targetId')?.dirty) {
        this.form.patchValue({ targetId: target });
      }
    });
  }

  ngOnInit(): void {
    this.form.patchValue({
      auditId: this.initialAuditId(),
      sourceNodeId: this.initialSourceNodeId() ?? '',
      targetId: this.initialTargetId() ?? '',
    });
    this.updatePortValidation();
  }

  isConnectivity(): boolean {
    return this.form.get('vector')?.value === 'CONNECTIVITY';
  }

  isInvalid(controlName: string): boolean {
    const control = this.form.get(controlName);
    return !!(control && control.invalid && (control.touched || control.dirty));
  }

  onVectorChange(): void {
    this.updatePortValidation();
  }

  private updatePortValidation(): void {
    const portControl = this.form.get('port');
    if (!portControl) return;

    if (this.isConnectivity()) {
      portControl.setValidators([
        Validators.required,
        Validators.min(1),
        Validators.max(65535),
      ]);
      if (portControl.value === null) {
        portControl.setValue(443);
      }
    } else {
      portControl.clearValidators();
      portControl.setValue(null);
    }
    portControl.updateValueAndValidity();
  }

  onSubmit(): void {
    if (this.form.invalid || this.isSubmitting() || this.nodesLoading() || this.nodesError() || !this.availableNodes().length) {
      this.form.markAllAsTouched();
      return;
    }

    const val = this.form.value;
    const request: CreateTestCaseRequest = {
      auditId: String(val.auditId).trim(),
      sourceNodeId: String(val.sourceNodeId).trim(),
      targetId: String(val.targetId).trim(),
      protocol: String(val.protocol).trim().toUpperCase(),
      port: val.port !== null && val.port !== undefined ? Number(val.port) : null,
      vector: val.vector as TestVector,
      expectedResult: val.expectedResult as ExpectedResult,
    };

    this.formSubmit.emit(request);
  }
}
