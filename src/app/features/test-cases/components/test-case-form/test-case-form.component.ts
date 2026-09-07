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
    <div class="test-case-form-card">
      <div class="card-top-accent"></div>

      <div class="card-inner">
        <!-- Form Header -->
        <div class="form-header">
          <div class="header-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
              <polyline points="14 2 14 8 20 8"></polyline>
              <line x1="12" y1="18" x2="12" y2="12"></line>
              <line x1="9" y1="15" x2="15" y2="15"></line>
            </svg>
          </div>
          <div>
            <h2 class="form-title">Definir Caso de Prueba</h2>
            <p class="form-subtitle">
              Configura los parámetros del vector de auditoría y la política de segmentación esperada (HU-007)
            </p>
          </div>
        </div>

        <form [formGroup]="form" (ngSubmit)="onSubmit()" class="form-body">
          <!-- Audit ID -->
          <div class="form-group">
            <label class="field-label" for="auditIdInput">
              <span>Identificador de Auditoría</span>
              <span class="req">*</span>
            </label>
            <div class="input-wrap">
              <input
                id="auditIdInput"
                type="text"
                formControlName="auditId"
                placeholder="ej. audit-2026-01"
                class="form-input font-mono"
                [class.has-error]="isInvalid('auditId')"
              />
            </div>
            @if (isInvalid('auditId')) {
              <span class="error-msg">El identificador de auditoría es obligatorio.</span>
            }
          </div>

          <!-- Source Node & Vector in 2 Columns -->
          <div class="form-row-2">
            <!-- Source ESP32 Node -->
            <div class="form-group">
              <label class="field-label" for="sourceNodeSelect">
                <span>Nodo ESP32 Origen</span>
                <span class="req">*</span>
              </label>
              <div class="select-wrap">
                <select
                  id="sourceNodeSelect"
                  formControlName="sourceNodeId"
                  class="form-select font-mono"
                  [class.has-error]="isInvalid('sourceNodeId')"
                >
                  <option value="" disabled>Seleccione un nodo origen...</option>
                  @for (node of availableNodes(); track node.nodeId) {
                    <option [value]="node.nodeId">
                      {{ node.nodeId }} ({{ node.logicalSegment }} &bull; {{ node.status }})
                    </option>
                  }
                </select>
              </div>
              @if (isInvalid('sourceNodeId')) {
                <span class="error-msg">Debe seleccionar un nodo origen.</span>
              }
            </div>

            <!-- Vector -->
            <div class="form-group">
              <label class="field-label" for="vectorSelect">
                <span>Vector de Auditoría</span>
                <span class="req">*</span>
              </label>
              <div class="select-wrap">
                <select
                  id="vectorSelect"
                  formControlName="vector"
                  (change)="onVectorChange()"
                  class="form-select"
                >
                  <option value="CONNECTIVITY">CONNECTIVITY (Conectividad TCP/L4)</option>
                  <option value="RECONNAISSANCE">RECONNAISSANCE (Escaneo controlado)</option>
                  <option value="HID">HID (Inyección periférico)</option>
                </select>
              </div>
            </div>
          </div>

          <!-- Target Identifier (Full Width for Long Target Names) -->
          <div class="form-group">
            <label class="field-label" for="targetIdInput">
              <span>Objetivo de Red (Target ID)</span>
              <span class="req">*</span>
            </label>
            <div class="input-wrap">
              <input
                id="targetIdInput"
                type="text"
                formControlName="targetId"
                placeholder="ej. db-server, api-gateway o IP destino"
                class="form-input font-mono"
                [class.has-error]="isInvalid('targetId')"
              />
            </div>
            @if (isInvalid('targetId')) {
              <span class="error-msg">El objetivo es obligatorio.</span>
            }
          </div>

          <!-- Protocol & Port in 2 Columns -->
          <div class="form-row-2">
            <!-- Protocol -->
            <div class="form-group">
              <label class="field-label" for="protocolInput">
                <span>Protocolo / Servicio</span>
                <span class="req">*</span>
              </label>
              <div class="input-wrap">
                <input
                  id="protocolInput"
                  type="text"
                  formControlName="protocol"
                  placeholder="TCP, HTTP, UDP..."
                  class="form-input font-mono uppercase"
                  [class.has-error]="isInvalid('protocol')"
                />
              </div>
              @if (isInvalid('protocol')) {
                <span class="error-msg">El protocolo es obligatorio.</span>
              }
            </div>

            <!-- Port -->
            <div class="form-group">
              <label class="field-label" for="portInput">
                <span>Puerto Destino</span>
                @if (isConnectivity()) {
                  <span class="req">*</span>
                } @else {
                  <span class="opt-label">(opcional)</span>
                }
              </label>
              <div class="input-wrap">
                <input
                  id="portInput"
                  type="number"
                  formControlName="port"
                  placeholder="ej. 443, 80, 5432"
                  min="1"
                  max="65535"
                  class="form-input font-mono"
                  [class.has-error]="isInvalid('port')"
                />
              </div>
              @if (isInvalid('port')) {
                <span class="error-msg">Puerto válido (1-65535) requerido.</span>
              }
            </div>
          </div>

          <!-- Expected Result Radio Options -->
          <div class="form-group">
            <label class="field-label">
              <span>Resultado Esperado de Segmentación</span>
              <span class="req">*</span>
            </label>
            <div class="expected-result-grid">
              <label
                class="result-card"
                [class.selected-allowed]="form.value.expectedResult === 'ALLOWED'"
              >
                <input type="radio" formControlName="expectedResult" value="ALLOWED" class="sr-only" />
                <span class="result-title text-allowed">
                  <span class="result-dot"></span>
                  ALLOWED
                </span>
                <span class="result-desc">Tráfico permitido</span>
              </label>

              <label
                class="result-card"
                [class.selected-blocked]="form.value.expectedResult === 'BLOCKED'"
              >
                <input type="radio" formControlName="expectedResult" value="BLOCKED" class="sr-only" />
                <span class="result-title text-blocked">
                  <span class="result-dot"></span>
                  BLOCKED
                </span>
                <span class="result-desc">Contenido por política</span>
              </label>

              <label
                class="result-card"
                [class.selected-unreachable]="form.value.expectedResult === 'UNREACHABLE'"
              >
                <input type="radio" formControlName="expectedResult" value="UNREACHABLE" class="sr-only" />
                <span class="result-title text-unreachable">
                  <span class="result-dot"></span>
                  UNREACHABLE
                </span>
                <span class="result-desc">Ruta inalcanzable</span>
              </label>
            </div>
          </div>

          <!-- Submit Action -->
          <div class="form-actions">
            <button
              type="submit"
              [disabled]="form.invalid || isSubmitting()"
              class="submit-btn"
            >
              @if (isSubmitting()) {
                <span class="spinner animate-spin"></span>
                <span>Registrando Caso...</span>
              } @else {
                <svg class="btn-icon" viewBox="0 0 20 20" fill="currentColor">
                  <path fill-rule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm1-11a1 1 0 10-2 0v2H7a1 1 0 100 2h2v2a1 1 0 102 0v-2h2a1 1 0 100-2h-2V7z" clip-rule="evenodd"/>
                </svg>
                <span>Guardar Caso de Prueba</span>
              }
            </button>
          </div>
        </form>
      </div>
    </div>
  `,
  styles: [
    `
      .test-case-form-card {
        font-family: inherit;
        background: #fff;
        border: 1px solid #e2e8f0;
        border-radius: 0.75rem;
        box-shadow: 0 4px 6px -1px rgba(15, 23, 42, 0.05);
        overflow: hidden;
      }
      .card-top-accent {
        height: 4px;
        background: linear-gradient(90deg, #2563eb, #06b6d4);
      }
      .card-inner { padding: 1.5rem; }
      .form-header {
        display: flex;
        align-items: flex-start;
        gap: 0.875rem;
        margin-bottom: 1.25rem;
        padding-bottom: 1rem;
        border-bottom: 1px solid #f1f5f9;
      }
      .header-icon {
        width: 2.5rem;
        height: 2.5rem;
        border-radius: 0.5rem;
        background: #eff6ff;
        color: #2563eb;
        display: grid;
        place-items: center;
        flex-shrink: 0;
        svg { width: 1.35rem; height: 1.35rem; }
      }
      .form-title {
        margin: 0;
        font-size: 1.125rem;
        font-weight: 700;
        color: #0f172a;
      }
      .form-subtitle {
        margin: 0.25rem 0 0;
        font-size: 0.75rem;
        color: #64748b;
        line-height: 1.4;
      }
      .form-body {
        display: flex;
        flex-direction: column;
        gap: 1rem;
      }
      .form-row-2 {
        display: grid;
        grid-template-columns: repeat(1, minmax(0, 1fr));
        gap: 0.875rem;
        @media (min-width: 640px) {
          grid-template-columns: repeat(2, minmax(0, 1fr));
        }
      }
      .form-group {
        display: flex;
        flex-direction: column;
        gap: 0.35rem;
      }
      .field-label {
        display: inline-flex;
        align-items: center;
        gap: 0.25rem;
        font-size: 0.75rem;
        font-weight: 600;
        color: #334155;
      }
      .req { color: #ef4444; }
      .opt-label { font-size: 0.6875rem; color: #94a3b8; font-weight: 400; }
      .input-wrap, .select-wrap { width: 100%; }
      .form-input, .form-select {
        width: 100%;
        height: 2.375rem;
        padding: 0.45rem 0.75rem;
        font-size: 0.8125rem;
        color: #0f172a;
        background: #f8fafc;
        border: 1px solid #cbd5e1;
        border-radius: 0.375rem;
        box-sizing: border-box;
        transition: 0.15s;
        &::placeholder { color: #94a3b8; }
        &:focus {
          outline: none;
          background: #fff;
          border-color: #2563eb;
          box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.12);
        }
        &.has-error {
          border-color: #f87171 !important;
          background: #fef2f2;
        }
      }
      .form-select {
        cursor: pointer;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .font-mono { font-family: monospace; }
      .uppercase { text-transform: uppercase; }
      .error-msg { font-size: 0.6875rem; color: #dc2626; }
      .expected-result-grid {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: 0.625rem;
      }
      .result-card {
        cursor: pointer;
        border: 1px solid #e2e8f0;
        background: #f8fafc;
        border-radius: 0.5rem;
        padding: 0.625rem 0.5rem;
        display: flex;
        flex-direction: column;
        align-items: center;
        text-align: center;
        gap: 0.25rem;
        transition: 0.15s;
        user-select: none;
        box-sizing: border-box;
        &:hover { background: #fff; border-color: #cbd5e1; }
      }
      .result-title {
        display: inline-flex;
        align-items: center;
        gap: 0.35rem;
        font-size: 0.75rem;
        font-weight: 700;
      }
      .result-desc { font-size: 0.625rem; color: #64748b; }
      .result-dot { width: 6px; height: 6px; border-radius: 50%; background: currentColor; }
      .text-allowed { color: #059669; }
      .text-blocked { color: #d97706; }
      .text-unreachable { color: #475569; }
      .selected-allowed {
        border-color: #10b981 !important;
        background: #ecfdf5 !important;
      }
      .selected-blocked {
        border-color: #f59e0b !important;
        background: #fffbeb !important;
      }
      .selected-unreachable {
        border-color: #64748b !important;
        background: #f1f5f9 !important;
      }
      .form-actions {
        padding-top: 0.875rem;
        border-top: 1px solid #f1f5f9;
        display: flex;
        justify-content: flex-end;
      }
      .submit-btn {
        display: inline-flex;
        align-items: center;
        gap: 0.5rem;
        padding: 0.625rem 1.25rem;
        font-size: 0.8125rem;
        font-weight: 600;
        color: #fff;
        background: linear-gradient(135deg, #2563eb, #1d4ed8);
        border: none;
        border-radius: 0.375rem;
        cursor: pointer;
        box-shadow: 0 2px 8px rgba(37, 99, 235, 0.35);
        transition: 0.2s;
        &:hover:not(:disabled) {
          background: linear-gradient(135deg, #3b82f6, #2563eb);
          box-shadow: 0 4px 12px rgba(37, 99, 235, 0.45);
          transform: translateY(-1px);
        }
        &:active:not(:disabled) { transform: translateY(0); }
        &:disabled { opacity: 0.5; cursor: not-allowed; }
      }
      .btn-icon { width: 1rem; height: 1rem; }
      .spinner {
        width: 0.875rem;
        height: 0.875rem;
        border: 2px solid #fff;
        border-top-color: transparent;
        border-radius: 50%;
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
      .animate-spin { animation: spin 0.8s linear infinite; }
      @keyframes spin { to { transform: rotate(360deg); } }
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
