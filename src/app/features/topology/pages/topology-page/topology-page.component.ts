import { ChangeDetectionStrategy, Component, inject, OnInit } from '@angular/core';
import { TopologyDetailsPanelComponent } from '../../components/topology-details-panel/topology-details-panel.component';
import { TopologyGraphComponent } from '../../components/topology-graph/topology-graph.component';
import { TopologyLegendComponent } from '../../components/topology-legend/topology-legend.component';
import { TopologyFacade } from '../../facades/topology.facade';

@Component({
  selector: 'app-topology-page',
  standalone: true,
  imports: [
    TopologyGraphComponent,
    TopologyDetailsPanelComponent,
    TopologyLegendComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="topology-page max-w-7xl mx-auto p-6 space-y-4">
      <!-- Page Header -->
      <div class="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <h1 class="text-2xl font-bold text-slate-900 tracking-tight">Topología Lógica Auditada</h1>
          <p class="text-sm text-slate-500 mt-1">
            Segmentos lógicos, nodos ESP32 y activos objetivo (HU-006 &bull; Cytoscape.js)
          </p>
        </div>

        <div class="flex items-center gap-3">
          <button
            type="button"
            (click)="facade.loadTopology()"
            [disabled]="facade.isLoading()"
            class="px-4 py-2 bg-slate-900 text-white rounded-md text-sm font-medium hover:bg-slate-800 transition-colors disabled:opacity-50 flex items-center gap-2"
          >
            @if (facade.isLoading()) {
              <span class="inline-block animate-spin h-4 w-4 border-2 border-white border-t-transparent rounded-full"></span>
              <span>Cargando...</span>
            } @else {
              <span>Actualizar Topología</span>
            }
          </button>
        </div>
      </div>

      <!-- Audit Path Identification Bar -->
      <div class="audit-path-bar p-3 bg-white rounded-lg border border-slate-200 flex flex-wrap items-center justify-between gap-3 text-xs shadow-sm">
        <div class="flex items-center gap-4 flex-wrap">
          <span class="font-semibold text-slate-500 uppercase tracking-wider text-[10px]">Ruta de Auditoría:</span>

          <div class="flex items-center gap-1.5">
            <span class="text-slate-400">Origen:</span>
            @if (facade.originNode(); as orig) {
              <span class="font-mono font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                {{ orig.resourceId }}
              </span>
              @if (facade.originSegment(); as origSeg) {
                <span class="text-slate-400">en</span>
                <span class="font-medium text-slate-700 bg-slate-100 px-1.5 py-0.5 rounded">
                  {{ origSeg.label }}
                </span>
              }
            } @else {
              <span class="text-slate-400 italic">No seleccionado</span>
            }
          </div>

          <span class="text-slate-300 font-bold">&rarr;</span>

          <div class="flex items-center gap-1.5">
            <span class="text-slate-400">Destino:</span>
            @if (facade.targetAsset(); as target) {
              <span class="font-mono font-semibold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded border border-indigo-200">
                {{ target.resourceId }}
              </span>
              @if (facade.targetSegment(); as targetSeg) {
                <span class="text-slate-400">en</span>
                <span class="font-medium text-slate-700 bg-slate-100 px-1.5 py-0.5 rounded">
                  {{ targetSeg.label }}
                </span>
              }
            } @else {
              <span class="text-slate-400 italic">No seleccionado</span>
            }
          </div>
        </div>

        @if (facade.originNodeId() || facade.targetAssetId()) {
          <button
            type="button"
            (click)="facade.clearAuditPath()"
            class="text-xs text-red-600 hover:text-red-800 font-medium underline"
          >
            Limpiar Ruta
          </button>
        }
      </div>

      <!-- Error State -->
      @if (facade.error(); as errorMsg) {
        <div class="p-4 bg-red-50 border border-red-200 rounded-lg text-sm text-red-800 flex items-center justify-between">
          <span>{{ errorMsg }}</span>
          <button
            type="button"
            (click)="facade.loadTopology()"
            class="text-xs font-semibold underline hover:text-red-900 ml-4"
          >
            Reintentar
          </button>
        </div>
      }

      <!-- Main Canvas & Details Grid -->
      <div class="grid grid-cols-1 lg:grid-cols-4 gap-4 items-start">
        <!-- Canvas Area (3 cols on large) -->
        <div class="lg:col-span-3 relative graph-canvas-container w-full">
          <app-topology-graph
            [nodes]="facade.nodes()"
            [edges]="facade.edges()"
            [selectedElementId]="facade.selectedElementId()"
            [auditPath]="facade.auditPath()"
            (elementSelected)="facade.selectElement($event)"
          />

          <!-- Floating Legend -->
          <div class="absolute top-4 left-4 z-10 max-w-xs">
            <app-topology-legend />
          </div>
        </div>

        <!-- Details Panel (1 col on large) -->
        <div class="lg:col-span-1">
          @if (facade.selectedElement()) {
            <app-topology-details-panel
              [element]="facade.selectedElement()"
              (close)="facade.selectElement(null)"
              (setAsOrigin)="facade.setAuditPath($event, facade.targetAssetId())"
              (setAsTarget)="facade.setAuditPath(facade.originNodeId(), $event)"
            />
          } @else {
            <div class="p-5 bg-white rounded-lg border border-slate-200 text-center text-slate-400 text-xs shadow-sm">
              <p class="font-medium text-slate-600 mb-1">Inspección de Topología</p>
              <p>Haz clic en cualquier elemento (Segmento, ESP32 o Servidor) en el grafo para consultar sus detalles y fijar origen/destino de auditoría.</p>
            </div>
          }
        </div>
      </div>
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
      .p-5 {
        padding: 1.25rem;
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
      .px-2 {
        padding-left: 0.5rem;
        padding-right: 0.5rem;
      }
      .px-1\\.5 {
        padding-left: 0.375rem;
        padding-right: 0.375rem;
      }
      .py-0\\.5 {
        padding-top: 0.125rem;
        padding-bottom: 0.125rem;
      }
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
      .items-start {
        align-items: flex-start;
      }
      .justify-between {
        justify-content: space-between;
      }
      .gap-1\\.5 {
        gap: 0.375rem;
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
      @media (min-width: 1024px) {
        .lg\\:grid-cols-4 {
          grid-template-columns: repeat(4, minmax(0, 1fr));
        }
        .lg\\:col-span-3 {
          grid-column: span 3 / span 3;
        }
        .lg\\:col-span-1 {
          grid-column: span 1 / span 1;
        }
      }
      .relative {
        position: relative;
      }
      .absolute {
        position: absolute;
      }
      .top-4 {
        top: 1rem;
      }
      .left-4 {
        left: 1rem;
      }
      .z-10 {
        z-index: 10;
      }
      .w-full {
        width: 100%;
      }
      .graph-canvas-container {
        height: 600px;
        min-height: 520px;
      }
      .max-w-xs {
        max-width: 20rem;
      }
      .rounded-lg {
        border-radius: 0.5rem;
      }
      .rounded-md {
        border-radius: 0.375rem;
      }
      .rounded {
        border-radius: 0.25rem;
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
      .border-slate-200 {
        border-color: #e2e8f0;
      }
      .border-emerald-200 {
        border-color: #a7f3d0;
      }
      .border-indigo-200 {
        border-color: #c7d2fe;
      }
      .border-red-200 {
        border-color: #fecaca;
      }
      .bg-white {
        background-color: #ffffff;
      }
      .bg-slate-100 {
        background-color: #f1f5f9;
      }
      .bg-slate-900 {
        background-color: #0f172a;
      }
      .bg-slate-800 {
        background-color: #1e293b;
      }
      .bg-emerald-50 {
        background-color: #ecfdf5;
      }
      .bg-indigo-50 {
        background-color: #eef2ff;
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
      .text-slate-300 {
        color: #cbd5e1;
      }
      .text-emerald-700 {
        color: #047857;
      }
      .text-indigo-700 {
        color: #4338ca;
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
      .text-2xl {
        font-size: 1.5rem;
      }
      .text-\\[10px\\] {
        font-size: 10px;
      }
      .font-mono {
        font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      }
      .font-bold {
        font-weight: 700;
      }
      .font-semibold {
        font-weight: 600;
      }
      .font-medium {
        font-weight: 500;
      }
      .tracking-tight {
        letter-spacing: -0.025em;
      }
      .tracking-wider {
        letter-spacing: 0.05em;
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
export class TopologyPageComponent implements OnInit {
  readonly facade = inject(TopologyFacade);

  ngOnInit(): void {
    this.facade.loadTopology();
  }
}
