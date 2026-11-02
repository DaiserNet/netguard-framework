import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Esp32Node } from '../../../nodes/models/node.model';
import { TestCase } from '../../../test-cases/models/test-case.model';

@Component({
  selector: 'app-order-test-panel',
  standalone: true,
  imports: [FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="order-test-panel bg-white p-5 rounded-lg border border-slate-200 shadow-sm text-xs">
      <div class="flex items-center justify-between pb-3 mb-4 border-b border-slate-100">
        <div>
          <h2 class="text-base font-bold text-slate-900">Preparar prueba de auditoría</h2>
          <p class="text-[11px] text-slate-500">
            Selecciona un nodo disponible y el caso que quieres verificar.
          </p>
        </div>
      </div>

      <div class="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
        <!-- 1. Node Selector (Only ACTIVE nodes) -->
        <div>
          <label for="audit-node" class="block font-semibold text-slate-700 mb-1">
            1. Nodo de origen
          </label>
          <select
            id="audit-node"
            [ngModel]="selectedNode()?.nodeId ?? ''"
            (ngModelChange)="selectNode.emit($event)"
            class="w-full px-3 py-2 border border-slate-300 rounded text-xs focus:outline-none focus:border-blue-500 bg-white font-mono"
          >
            <option value="" disabled>Selecciona un nodo disponible…</option>
            @for (node of activeNodes(); track node.nodeId) {
              <option [value]="node.nodeId">
                {{ node.nodeId }} ({{ node.logicalSegment }} &bull; ACTIVE)
              </option>
            }
          </select>

          @if (activeNodes().length === 0) {
            <p class="text-[11px] text-amber-600 mt-1">
              No hay nodos disponibles. Conecta un ESP32 al laboratorio para habilitar las pruebas.
            </p>
          }
        </div>

        <!-- 2. Test Case Selector -->
        <div>
          <label for="audit-case" class="block font-semibold text-slate-700 mb-1">
            2. Caso de prueba
          </label>
          <select
            id="audit-case"
            [ngModel]="selectedTestCase()?.id ?? ''"
            (ngModelChange)="selectTestCase.emit($event)"
            [disabled]="!selectedNode() || availableTestCases().length === 0"
            class="w-full px-3 py-2 border border-slate-300 rounded text-xs focus:outline-none focus:border-blue-500 bg-white font-mono disabled:bg-slate-50"
          >
            <option value="" disabled>Selecciona un caso de prueba…</option>
            @for (tc of availableTestCases(); track tc.id) {
              <option [value]="tc.id">
                [{{ tc.vector }}] &rarr; {{ tc.targetId }} ({{ tc.protocol }}{{ tc.port ? ':' + tc.port : '' }})
              </option>
            }
          </select>

          @if (selectedNode() && availableTestCases().length === 0) {
            <p class="text-[11px] text-slate-400 mt-1">
              No hay casos de prueba registrados para el nodo {{ selectedNode()?.nodeId }}.
            </p>
          }
        </div>
      </div>

      <!-- Preview of Selected Test Case -->
      @if (selectedTestCase(); as tc) {
        <div class="p-3 bg-slate-50 border border-slate-200 rounded mb-4">
          <div class="flex flex-wrap items-center justify-between gap-2 text-xs mb-2">
            <span class="font-bold text-slate-700 font-mono">{{ tc.sourceNodeId }} &rarr; {{ tc.targetId }}</span>
            <div class="flex items-center gap-2">
              <span class="px-2 py-0.5 rounded bg-blue-100 text-blue-800 font-bold uppercase text-[10px]">
                {{ tc.vector }}
              </span>
              <span class="px-2 py-0.5 rounded bg-slate-200 text-slate-800 font-bold uppercase text-[10px]">
                Exp: {{ tc.expectedResult }}
              </span>
            </div>
          </div>

          <div class="grid grid-cols-2 md:grid-cols-4 gap-2 text-[11px] text-slate-600">
            <div>
              <span class="text-slate-400 block">Protocolo:</span>
              <span class="font-mono font-semibold">{{ tc.protocol }}</span>
            </div>
            <div>
              <span class="text-slate-400 block">Puerto:</span>
              <span class="font-mono font-semibold">{{ tc.port ?? 'N/A' }}</span>
            </div>
            <div>
              <span class="text-slate-400 block">Auditoría:</span>
              <span class="font-mono font-semibold">{{ tc.auditId }}</span>
            </div>
            <div>
              <span class="text-slate-400 block">Caso ID:</span>
              <span class="font-mono">{{ tc.id.slice(0, 8) }}...</span>
            </div>
          </div>
        </div>
      }

      <!-- Order Action Bar -->
      <div class="flex items-center justify-between pt-2 border-t border-slate-100">
        <span class="text-[11px] text-slate-400">
          {{ canDispatch() ? "Nodo disponible · Caso seleccionado" : "Selecciona un nodo activo y un caso de prueba." }}
        </span>

        <button
          type="button"
          (click)="dispatch.emit()"
          [disabled]="!canDispatch()"
          class="px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded text-xs font-bold transition-all disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-2 shadow-sm"
        >
          @if (isDispatching()) {
            <span class="inline-block animate-spin h-3.5 w-3.5 border-2 border-white border-t-transparent rounded-full"></span>
            <span>Despachando orden...</span>
          } @else {
            <span>&#9658; Ejecutar prueba</span>
          }
        </button>
      </div>
    </div>
  `,
  styles: [
    `
      .order-test-panel {
        font-family: inherit;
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
      .gap-2 {
        gap: 0.5rem;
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
      .grid-cols-2 {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
      @media (min-width: 768px) {
        .md\\:grid-cols-2 {
          grid-template-columns: repeat(2, minmax(0, 1fr));
        }
        .md\\:grid-cols-4 {
          grid-template-columns: repeat(4, minmax(0, 1fr));
        }
      }
      .w-full {
        width: 100%;
      }
      .p-5 {
        padding: 1.25rem;
      }
      .p-3 {
        padding: 0.75rem;
      }
      .pb-3 {
        padding-bottom: 0.75rem;
      }
      .pt-2 {
        padding-top: 0.5rem;
      }
      .px-3 {
        padding-left: 0.75rem;
        padding-right: 0.75rem;
      }
      .py-2 {
        padding-top: 0.5rem;
        padding-bottom: 0.5rem;
      }
      .px-5 {
        padding-left: 1.25rem;
        padding-right: 1.25rem;
      }
      .py-2\\.5 {
        padding-top: 0.625rem;
        padding-bottom: 0.625rem;
      }
      .px-2 {
        padding-left: 0.5rem;
        padding-right: 0.5rem;
      }
      .py-0\\.5 {
        padding-top: 0.125rem;
        padding-bottom: 0.125rem;
      }
      .mb-1 {
        margin-bottom: 0.25rem;
      }
      .mb-2 {
        margin-bottom: 0.5rem;
      }
      .mb-4 {
        margin-bottom: 1rem;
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
        border-width: 1px;
        border-style: solid;
      }
      .border-b {
        border-bottom-width: 1px;
        border-bottom-style: solid;
      }
      .border-t {
        border-top-width: 1px;
        border-top-style: solid;
      }
      .border-slate-200 {
        border-color: #e2e8f0;
      }
      .border-slate-300 {
        border-color: #cbd5e1;
      }
      .border-slate-100 {
        border-color: #f1f5f9;
      }
      .bg-white {
        background-color: #ffffff;
      }
      .bg-slate-50 {
        background-color: #f8fafc;
      }
      .bg-blue-600 {
        background-color: #2563eb;
      }
      .bg-blue-700:hover {
        background-color: #1d4ed8;
      }
      .bg-blue-100 {
        background-color: #dbeafe;
      }
      .bg-slate-200 {
        background-color: #e2e8f0;
      }
      .text-white {
        color: #ffffff;
      }
      .text-slate-900 {
        color: #0f172a;
      }
      .text-slate-800 {
        color: #1e293b;
      }
      .text-slate-700 {
        color: #334155;
      }
      .text-slate-600 {
        color: #475569;
      }
      .text-slate-500 {
        color: #64748b;
      }
      .text-slate-400 {
        color: #94a3b8;
      }
      .text-blue-800 {
        color: #1e40af;
      }
      .text-amber-600 {
        color: #d97706;
      }
      .text-xs {
        font-size: 0.75rem;
      }
      .text-base {
        font-size: 1rem;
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
      .font-semibold {
        font-weight: 600;
      }
      .font-bold {
        font-weight: 700;
      }
      .uppercase {
        text-transform: uppercase;
      }
      .shadow-sm {
        box-shadow: 0 1px 2px 0 rgba(0, 0, 0, 0.05);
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
export class OrderTestPanelComponent {
  readonly activeNodes = input.required<Esp32Node[]>();
  readonly selectedNode = input<Esp32Node | null>(null);
  readonly availableTestCases = input.required<TestCase[]>();
  readonly selectedTestCase = input<TestCase | null>(null);
  readonly canDispatch = input<boolean>(false);
  readonly isDispatching = input<boolean>(false);

  readonly selectNode = output<string>();
  readonly selectTestCase = output<string>();
  readonly dispatch = output<void>();
  readonly resetRequested = output<void>();
}
