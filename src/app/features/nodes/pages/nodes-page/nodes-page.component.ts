import { ChangeDetectionStrategy, Component, inject, OnInit } from '@angular/core';
import { NodeListComponent } from '../../components/node-list/node-list.component';
import { NodesFacade } from '../../facades/nodes.facade';

@Component({
  selector: 'app-nodes-page',
  standalone: true,
  imports: [NodeListComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="nodes-page max-w-7xl mx-auto p-6 space-y-6">
      <!-- Page Header -->
      <div class="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <h1 class="text-2xl font-bold text-slate-900 tracking-tight">Estado Operativo de Nodos ESP32</h1>
          <p class="text-sm text-slate-500 mt-1">
            Supervisión física de nodos en tiempo real (HU-005)
          </p>
        </div>

        <div class="flex items-center gap-3">
          <button
            type="button"
            (click)="facade.loadNodes()"
            [disabled]="facade.isLoading()"
            class="px-4 py-2 bg-slate-900 text-white rounded-md text-sm font-medium hover:bg-slate-800 transition-colors disabled:opacity-50 flex items-center gap-2"
          >
            @if (facade.isLoading()) {
              <span class="inline-block animate-spin h-4 w-4 border-2 border-white border-t-transparent rounded-full"></span>
              <span>Cargando...</span>
            } @else {
              <span>Actualizar</span>
            }
          </button>
        </div>
      </div>

      <!-- Metrics Cards -->
      <div class="grid grid-cols-2 md:grid-cols-5 gap-3">
        <div class="metric-card bg-white p-3 rounded-lg border border-slate-200">
          <span class="text-xs text-slate-500 block">Total Nodos</span>
          <span class="text-xl font-bold text-slate-800 font-mono">{{ facade.totalCount() }}</span>
        </div>
        <div class="metric-card bg-white p-3 rounded-lg border border-emerald-200 bg-emerald-50/20">
          <span class="text-xs text-emerald-700 block">Activos</span>
          <span class="text-xl font-bold text-emerald-600 font-mono">{{ facade.activeNodes().length }}</span>
        </div>
        <div class="metric-card bg-white p-3 rounded-lg border border-blue-200 bg-blue-50/20">
          <span class="text-xs text-blue-700 block">Ejecutando</span>
          <span class="text-xl font-bold text-blue-600 font-mono">{{ facade.executingNodes().length }}</span>
        </div>
        <div class="metric-card bg-white p-3 rounded-lg border border-slate-200 bg-slate-50">
          <span class="text-xs text-slate-500 block">Inactivos</span>
          <span class="text-xl font-bold text-slate-600 font-mono">{{ facade.inactiveNodes().length }}</span>
        </div>
        <div class="metric-card bg-white p-3 rounded-lg border border-red-200 bg-red-50/20">
          <span class="text-xs text-red-700 block">Con Error</span>
          <span class="text-xl font-bold text-red-600 font-mono">{{ facade.errorNodes().length }}</span>
        </div>
      </div>

      <!-- Error message -->
      @if (facade.error(); as errorMessage) {
        <div class="p-4 bg-red-50 border border-red-200 rounded-lg text-sm text-red-800 flex items-center justify-between">
          <span>{{ errorMessage }}</span>
          <button
            type="button"
            (click)="facade.loadNodes()"
            class="text-xs font-semibold underline hover:text-red-900 ml-4"
          >
            Reintentar
          </button>
        </div>
      }

      <!-- Node List Component -->
      <app-node-list
        [nodes]="facade.nodes()"
        [selectedNodeId]="facade.selectedNodeId()"
        (selectNode)="facade.selectNode($event)"
      />
    </div>
  `,
  styles: [
    `
      .max-w-7xl {
        max-width: 80rem;
      }
      .mx-auto {
        margin-left: auto;
        margin-right: auto;
      }
      .p-6 {
        padding: 1.5rem;
      }
      .p-4 {
        padding: 1rem;
      }
      .p-3 {
        padding: 0.75rem;
      }
      .pb-4 {
        padding-bottom: 1rem;
      }
      .px-4 {
        padding-left: 1rem;
        padding-right: 1rem;
      }
      .py-2 {
        padding-top: 0.5rem;
        padding-bottom: 0.5rem;
      }
      .space-y-6 > * + * {
        margin-top: 1.5rem;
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
      .gap-3 {
        gap: 0.75rem;
      }
      .gap-4 {
        gap: 1rem;
      }
      .grid {
        display: grid;
      }
      .grid-cols-2 {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
      @media (min-width: 768px) {
        .md\\:grid-cols-5 {
          grid-template-columns: repeat(5, minmax(0, 1fr));
        }
      }
      .border {
        border-width: 1px;
        border-style: solid;
      }
      .border-b {
        border-bottom-width: 1px;
        border-bottom-style: solid;
      }
      .border-slate-200 {
        border-color: #e2e8f0;
      }
      .border-emerald-200 {
        border-color: #a7f3d0;
      }
      .border-blue-200 {
        border-color: #bfdbfe;
      }
      .border-red-200 {
        border-color: #fecaca;
      }
      .rounded-lg {
        border-radius: 0.5rem;
      }
      .rounded-md {
        border-radius: 0.375rem;
      }
      .rounded-full {
        border-radius: 9999px;
      }
      .bg-white {
        background-color: #ffffff;
      }
      .bg-slate-50 {
        background-color: #f8fafc;
      }
      .bg-slate-900 {
        background-color: #0f172a;
      }
      .bg-slate-800 {
        background-color: #1e293b;
      }
      .bg-red-50 {
        background-color: #fef2f2;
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
      .text-slate-600 {
        color: #475569;
      }
      .text-slate-500 {
        color: #64748b;
      }
      .text-emerald-700 {
        color: #047857;
      }
      .text-emerald-600 {
        color: #059669;
      }
      .text-blue-700 {
        color: #1d4ed8;
      }
      .text-blue-600 {
        color: #2563eb;
      }
      .text-red-700 {
        color: #b91c1c;
      }
      .text-red-600 {
        color: #dc2626;
      }
      .text-red-800 {
        color: #991b1b;
      }
      .text-xs {
        font-size: 0.75rem;
      }
      .text-sm {
        font-size: 0.875rem;
      }
      .text-xl {
        font-size: 1.25rem;
      }
      .text-2xl {
        font-size: 1.5rem;
      }
      .font-mono {
        font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      }
      .font-bold {
        font-weight: 700;
      }
      .font-medium {
        font-weight: 500;
      }
      .font-semibold {
        font-weight: 600;
      }
      .tracking-tight {
        letter-spacing: -0.025em;
      }
      .block {
        display: block;
      }
      .inline-block {
        display: inline-block;
      }
      .cursor-pointer {
        cursor: pointer;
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
export class NodesPageComponent implements OnInit {
  readonly facade = inject(NodesFacade);

  ngOnInit(): void {
    this.facade.loadNodes();
  }
}
