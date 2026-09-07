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
  template: `
    <div class="test-case-form bg-white p-6 rounded-lg border border-slate-200 shadow-sm">
      <div class="mb-5 pb-3 border-b border-slate-100">
        <h2 class="text-lg font-bold text-slate-900">Definir Caso de Prueba</h2>
        <p class="text-xs text-slate-500 mt-1">
          Configura los parámetros del vector de auditoría y la política de segmentación esperada (HU-007)
        </p>
      </div>

      <form [formGroup]="form" (ngSubmit)="onSubmit()" class="space-y-4 text-xs">
        <!-- Audit ID -->
        <div>
          <label class="block font-medium text-slate-700 mb-1">Identificador de Auditoría</label>
          <input
            type="text"
            formControlName="auditId"
            placeholder="ej. audit-2026-01"
            class="w-full px-3 py-2 border rounded text-xs focus:outline-none focus:border-blue-500 font-mono"
            [class.border-red-400]="isInvalid('auditId')"
          />
          @if (isInvalid('auditId')) {
            <span class="text-red-600 text-[11px] mt-0.5 block">El identificador de auditoría es obligatorio.</span>
          }
        </div>

        <!-- Two Columns: Source Node & Vector -->
        <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
          <!-- Source ESP32 Node -->
          <div>
            <label class="block font-medium text-slate-700 mb-1">Nodo ESP32 Origen</label>
            <select
              formControlName="sourceNodeId"
              class="w-full px-3 py-2 border rounded text-xs focus:outline-none focus:border-blue-500 bg-white font-mono"
              [class.border-red-400]="isInvalid('sourceNodeId')"
            >
              <option value="" disabled>Seleccione un nodo origen...</option>
              @for (node of availableNodes(); track node.nodeId) {
                <option [value]="node.nodeId">
                  {{ node.nodeId }} ({{ node.logicalSegment }} &bull; {{ node.status }})
                </option>
              }
            </select>
            @if (isInvalid('sourceNodeId')) {
              <span class="text-red-600 text-[11px] mt-0.5 block">Debe seleccionar un nodo origen.</span>
            }
          </div>

          <!-- Vector -->
          <div>
            <label class="block font-medium text-slate-700 mb-1">Vector de Auditoría</label>
            <select
              formControlName="vector"
              (change)="onVectorChange()"
              class="w-full px-3 py-2 border rounded text-xs focus:outline-none focus:border-blue-500 bg-white font-medium"
            >
              <option value="CONNECTIVITY">CONNECTIVITY (Conectividad TCP/L4)</option>
              <option value="RECONNAISSANCE">RECONNAISSANCE (Escaneo controlado)</option>
              <option value="HID">HID (Inyección controlada de periférico)</option>
            </select>
          </div>
        </div>

        <!-- Target ID & Protocol/Port -->
        <div class="grid grid-cols-1 md:grid-cols-3 gap-3">
          <!-- Target Identifier -->
          <div class="md:col-span-1">
            <label class="block font-medium text-slate-700 mb-1">Objetivo (Target ID)</label>
            <input
              type="text"
              formControlName="targetId"
              placeholder="ej. db-server o api-gateway"
              class="w-full px-3 py-2 border rounded text-xs focus:outline-none focus:border-blue-500 font-mono"
              [class.border-red-400]="isInvalid('targetId')"
            />
            @if (isInvalid('targetId')) {
              <span class="text-red-600 text-[11px] mt-0.5 block">El objetivo es obligatorio.</span>
            }
          </div>

          <!-- Protocol -->
          <div>
            <label class="block font-medium text-slate-700 mb-1">Protocolo / Servicio</label>
            <input
              type="text"
              formControlName="protocol"
              placeholder="TCP, HTTP, HTTPS, ICMP..."
              class="w-full px-3 py-2 border rounded text-xs focus:outline-none focus:border-blue-500 uppercase font-mono"
              [class.border-red-400]="isInvalid('protocol')"
            />
            @if (isInvalid('protocol')) {
              <span class="text-red-600 text-[11px] mt-0.5 block">El protocolo es obligatorio.</span>
            }
          </div>

          <!-- Port -->
          <div>
            <label class="block font-medium text-slate-700 mb-1">
              Puerto Destino
              @if (isConnectivity()) {
                <span class="text-red-500">*</span>
              } @else {
                <span class="text-slate-400 font-normal">(opcional)</span>
              }
            </label>
            <input
              type="number"
              formControlName="port"
              placeholder="1 - 65535"
              min="1"
              max="65535"
              class="w-full px-3 py-2 border rounded text-xs focus:outline-none focus:border-blue-500 font-mono"
              [class.border-red-400]="isInvalid('port')"
            />
            @if (isInvalid('port')) {
              <span class="text-red-600 text-[11px] mt-0.5 block">Puerto válido (1-65535) requerido.</span>
            }
          </div>
        </div>

        <!-- Expected Result Radio Buttons -->
        <div>
          <label class="block font-medium text-slate-700 mb-2">Resultado Esperado de Segmentación</label>
          <div class="grid grid-cols-3 gap-3">
            <label
              class="cursor-pointer border p-3 rounded flex flex-col items-center justify-center text-center transition-all select-none"
              [class.selected-allowed]="form.value.expectedResult === 'ALLOWED'"
            >
              <input type="radio" formControlName="expectedResult" value="ALLOWED" class="sr-only" />
              <span class="font-bold text-emerald-700">ALLOWED</span>
              <span class="text-[10px] text-slate-500 mt-0.5">Tráfico permitido</span>
            </label>

            <label
              class="cursor-pointer border p-3 rounded flex flex-col items-center justify-center text-center transition-all select-none"
              [class.selected-blocked]="form.value.expectedResult === 'BLOCKED'"
            >
              <input type="radio" formControlName="expectedResult" value="BLOCKED" class="sr-only" />
              <span class="font-bold text-amber-700">BLOCKED</span>
              <span class="text-[10px] text-slate-500 mt-0.5">Contenido por política</span>
            </label>

            <label
              class="cursor-pointer border p-3 rounded flex flex-col items-center justify-center text-center transition-all select-none"
              [class.selected-unreachable]="form.value.expectedResult === 'UNREACHABLE'"
            >
              <input type="radio" formControlName="expectedResult" value="UNREACHABLE" class="sr-only" />
              <span class="font-bold text-slate-700">UNREACHABLE</span>
              <span class="text-[10px] text-slate-500 mt-0.5">Ruta inalcanzable</span>
            </label>
          </div>
        </div>

        <!-- Submit Button -->
        <div class="pt-3 border-t border-slate-100 flex items-center justify-end gap-3">
          <button
            type="submit"
            [disabled]="form.invalid || isSubmitting()"
            class="px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded text-xs font-semibold transition-colors disabled:opacity-50 flex items-center gap-2"
          >
            @if (isSubmitting()) {
              <span class="inline-block animate-spin h-3.5 w-3.5 border-2 border-white border-t-transparent rounded-full"></span>
              <span>Registrando...</span>
            } @else {
              <span>Guardar Caso de Prueba</span>
            }
          </button>
        </div>
      </form>
    </div>
  `,
  styles: [
    `
      .test-case-form {
        font-family: inherit;
      }
      .space-y-4 > * + * {
        margin-top: 1rem;
      }
      .flex {
        display: flex;
      }
      .flex-col {
        flex-direction: column;
      }
      .items-center {
        align-items: center;
      }
      .justify-center {
        justify-content: center;
      }
      .justify-end {
        justify-content: flex-end;
      }
      .text-center {
        text-align: center;
      }
      .gap-2 {
        gap: 0.5rem;
      }
      .gap-3 {
        gap: 0.75rem;
      }
      .gap-4 {
        gap: 1rem;
      }
      .grid {
        display: grid;
      }
      .grid-cols-1 {
        grid-template-columns: repeat(1, minmax(0, 1fr));
      }
      .grid-cols-3 {
        grid-template-columns: repeat(3, minmax(0, 1fr));
      }
      @media (min-width: 768px) {
        .md\\:grid-cols-2 {
          grid-template-columns: repeat(2, minmax(0, 1fr));
        }
        .md\\:grid-cols-3 {
          grid-template-columns: repeat(3, minmax(0, 1fr));
        }
        .md\\:col-span-1 {
          grid-column: span 1 / span 1;
        }
      }
      .w-full {
        width: 100%;
      }
      .p-6 {
        padding: 1.5rem;
      }
      .p-3 {
        padding: 0.75rem;
      }
      .px-3 {
        padding-left: 0.75rem;
        padding-right: 0.75rem;
      }
      .px-5 {
        padding-left: 1.25rem;
        padding-right: 1.25rem;
      }
      .py-2 {
        padding-top: 0.5rem;
        padding-bottom: 0.5rem;
      }
      .pb-3 {
        padding-bottom: 0.75rem;
      }
      .pt-3 {
        padding-top: 0.75rem;
      }
      .mb-1 {
        margin-bottom: 0.25rem;
      }
      .mb-2 {
        margin-bottom: 0.5rem;
      }
      .mb-5 {
        margin-bottom: 1.25rem;
      }
      .mt-0\\.5 {
        margin-top: 0.125rem;
      }
      .mt-1 {
        margin-top: 0.25rem;
      }
      .block {
        display: block;
      }
      .inline-block {
        display: inline-block;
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
        border: 1px solid #e2e8f0;
      }
      .border-b {
        border-bottom: 1px solid #f1f5f9;
      }
      .border-t {
        border-top: 1px solid #f1f5f9;
      }
      .border-red-400 {
        border-color: #f87171 !important;
      }
      .bg-white {
        background-color: #ffffff;
      }
      .bg-blue-600 {
        background-color: #2563eb;
      }
      .bg-blue-700:hover {
        background-color: #1d4ed8;
      }
      .text-white {
        color: #ffffff;
      }
      .text-slate-900 {
        color: #0f172a;
      }
      .text-slate-700 {
        color: #334155;
      }
      .text-slate-500 {
        color: #64748b;
      }
      .text-slate-400 {
        color: #94a3b8;
      }
      .text-red-500 {
        color: #ef4444;
      }
      .text-red-600 {
        color: #dc2626;
      }
      .text-emerald-700 {
        color: #047857;
      }
      .text-amber-700 {
        color: #b45309;
      }
      .text-xs {
        font-size: 0.75rem;
      }
      .text-lg {
        font-size: 1.125rem;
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
      .font-medium {
        font-weight: 500;
      }
      .font-semibold {
        font-weight: 600;
      }
      .font-bold {
        font-weight: 700;
      }
      .shadow-sm {
        box-shadow: 0 1px 2px 0 rgba(0, 0, 0, 0.05);
      }
      .sr-only {
        position: absolute;
        width: 1px;
        height: 1px;
        padding: 0;
        margin: -1px;
        overflow: hidden;
        clip: rect(0, 0, 0, 0);
        white-space: nowrap;
        border-width: 0;
      }
      .cursor-pointer {
        cursor: pointer;
      }
      .selected-allowed {
        border-color: #10b981;
        background-color: #ecfdf5;
        box-shadow: 0 0 0 2px rgba(16, 185, 129, 0.2);
      }
      .selected-blocked {
        border-color: #f59e0b;
        background-color: #fffbeb;
        box-shadow: 0 0 0 2px rgba(245, 158, 11, 0.2);
      }
      .selected-unreachable {
        border-color: #64748b;
        background-color: #f8fafc;
        box-shadow: 0 0 0 2px rgba(100, 116, 139, 0.2);
      }
      @keyframes spin {
        from {
          transform: rotate(0deg);
        }
        to {
          transform: rotate(360deg);
        }
      }
      .animate-spin {
        animation: spin 1s linear infinite;
      }
    `,
  ],
})
export class TestCaseFormComponent implements OnInit {
  private readonly fb = inject(FormBuilder);

  readonly availableNodes = input<Esp32Node[]>([]);
  readonly isSubmitting = input<boolean>(false);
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
    if (this.form.invalid || this.isSubmitting()) {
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
