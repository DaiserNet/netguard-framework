import { ChangeDetectionStrategy, Component, effect, inject, OnInit } from '@angular/core';
import { NodeCardComponent } from '../../../nodes/components/node-card/node-card.component';
import { TopologyGraphComponent } from '../../../topology/components/topology-graph/topology-graph.component';
import { TopologyFacade } from '../../../topology/facades/topology.facade';
import { RealtimeEventsFeedComponent } from '../../../realtime/components/realtime-events-feed/realtime-events-feed.component';
import { ExecutionProgressTrackerComponent } from '../../components/execution-progress-tracker/execution-progress-tracker.component';
import { OrderTestPanelComponent } from '../../components/order-test-panel/order-test-panel.component';
import { DashboardFacade } from '../../facades/dashboard.facade';

@Component({
  selector: 'app-dashboard-page',
  standalone: true,
  imports: [
    TopologyGraphComponent,
    NodeCardComponent,
    OrderTestPanelComponent,
    ExecutionProgressTrackerComponent,
    RealtimeEventsFeedComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="dashboard-page max-w-7xl mx-auto p-6 space-y-6">
      <!-- Dashboard Header -->
      <div class="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <h1 class="text-2xl font-bold text-slate-900 tracking-tight">Centro de Control de Auditoría</h1>
          <p class="text-xs text-slate-500 mt-1">
            Plataforma de auditoría distribuida para verificación de segmentación de red física (NetGuard-ESP)
          </p>
        </div>

        <div class="flex items-center gap-3">
          <button
            type="button"
            (click)="reloadAll()"
            class="px-4 py-2 bg-slate-900 text-white rounded-md text-xs font-medium hover:bg-slate-800 transition-colors flex items-center gap-2"
          >
            <span>Actualizar Todo</span>
          </button>
        </div>
      </div>

      <!-- Notification Alerts -->
      @if (dashboardFacade.dispatchSuccess(); as msg) {
        <div class="p-3 bg-emerald-50 border border-emerald-200 rounded text-xs text-emerald-800 flex items-center justify-between shadow-sm">
          <span>&check; {{ msg }}</span>
          <button type="button" (click)="dashboardFacade.resetExecution()" class="font-bold ml-2">&times;</button>
        </div>
      }

      @if (dashboardFacade.dispatchError(); as err) {
        <div class="p-3 bg-red-50 border border-red-200 rounded text-xs text-red-800 flex items-center justify-between shadow-sm">
          <span>&excl; {{ err }}</span>
          <button type="button" (click)="dashboardFacade.resetExecution()" class="font-bold ml-2">&times;</button>
        </div>
      }

      <!-- Top Section: Topology (Left) + ESP32 Nodes Status (Right) -->
      <div class="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <!-- Topology Graph (8 cols) -->
        <div class="lg:col-span-8 bg-white p-4 rounded-lg border border-slate-200 shadow-sm space-y-3">
          <div class="flex items-center justify-between pb-2 border-b border-slate-100">
            <div>
              <h2 class="text-sm font-bold text-slate-800">Topología Lógica del Escenario</h2>
              <p class="text-[11px] text-slate-400">Ruta resaltada en tiempo real según el caso seleccionado</p>
            </div>

            @if (topologyFacade.auditPath(); as path) {
              @if (path.originNodeId && path.targetAssetId) {
                <span class="text-[11px] font-mono text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                  {{ path.originNodeId }} &rarr; {{ path.targetAssetId }}
                </span>
              }
            }
          </div>

          <div class="h-[420px] w-full">
            <app-topology-graph
              [nodes]="topologyFacade.nodes()"
              [edges]="topologyFacade.edges()"
              [selectedElementId]="topologyFacade.selectedElementId()"
              [auditPath]="topologyFacade.auditPath()"
              (elementSelected)="onTopologyElementSelected($event)"
            />
          </div>
        </div>

        <!-- ESP32 Physical Nodes Overview (4 cols) -->
        <div class="lg:col-span-4 bg-white p-4 rounded-lg border border-slate-200 shadow-sm space-y-3">
          <div class="flex items-center justify-between pb-2 border-b border-slate-100">
            <div>
              <h2 class="text-sm font-bold text-slate-800">Nodos Físicos ESP32</h2>
              <p class="text-[11px] text-slate-400">Disponibilidad en tiempo real</p>
            </div>
            <span class="text-xs font-mono font-bold text-slate-700 bg-slate-100 px-2 py-0.5 rounded">
              {{ dashboardFacade.nodesFacade.nodes().length }} nodos
            </span>
          </div>

          <div class="space-y-3 max-h-[420px] overflow-y-auto pr-1">
            @for (node of dashboardFacade.nodesFacade.nodes(); track node.nodeId) {
              <app-node-card
                [node]="node"
                [isSelected]="dashboardFacade.selectedNodeId() === node.nodeId"
                (selectNode)="onNodeCardSelected($event)"
              />
            }
          </div>
        </div>
      </div>

      <!-- Bottom Section: Order Test Panel (Left) + Execution Progress (Right) -->
      <div class="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <!-- Order Test Panel (6 cols) -->
        <div class="lg:col-span-6">
          <app-order-test-panel
            [activeNodes]="dashboardFacade.activeNodes()"
            [selectedNode]="dashboardFacade.selectedNode()"
            [availableTestCases]="dashboardFacade.availableTestCases()"
            [selectedTestCase]="dashboardFacade.selectedTestCase()"
            [canDispatch]="dashboardFacade.canDispatch()"
            [isDispatching]="dashboardFacade.isDispatching()"
            (selectNode)="dashboardFacade.selectNode($event)"
            (selectTestCase)="dashboardFacade.selectTestCase($event)"
            (dispatch)="onDispatch()"
          />
        </div>

        <!-- Real-Time Execution Lifecycle Tracker (6 cols) -->
        <div class="lg:col-span-6">
          <app-execution-progress-tracker
            [timeline]="dashboardFacade.executionTimeline()"
            [currentStatus]="dashboardFacade.currentStatus()"
          />
        </div>
      </div>

      <!-- Live Audit Events Feed -->
      <div>
        <app-realtime-events-feed maxHeight="450px" />
      </div>
    </div>
  `,
  styles: [
    `
      .dashboard-page {
        font-family: inherit;
      }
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
      .pb-2 {
        padding-bottom: 0.5rem;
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
      .py-0\\.5 {
        padding-top: 0.125rem;
        padding-bottom: 0.125rem;
      }
      .pr-1 {
        padding-right: 0.25rem;
      }
      .space-y-6 > * + * {
        margin-top: 1.5rem;
      }
      .space-y-3 > * + * {
        margin-top: 0.75rem;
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
      .gap-2 {
        gap: 0.5rem;
      }
      .gap-3 {
        gap: 0.75rem;
      }
      .gap-4 {
        gap: 1rem;
      }
      .gap-6 {
        gap: 1.5rem;
      }
      .grid {
        display: grid;
      }
      .grid-cols-1 {
        grid-template-columns: repeat(1, minmax(0, 1fr));
      }
      @media (min-width: 1024px) {
        .lg\\:grid-cols-12 {
          grid-template-columns: repeat(12, minmax(0, 1fr));
        }
        .lg\\:col-span-8 {
          grid-column: span 8 / span 8;
        }
        .lg\\:col-span-4 {
          grid-column: span 4 / span 4;
        }
        .lg\\:col-span-6 {
          grid-column: span 6 / span 6;
        }
      }
      .h-\\[420px\\] {
        height: 420px;
      }
      .max-h-\\[420px\\] {
        max-height: 420px;
      }
      .overflow-y-auto {
        overflow-y: auto;
      }
      .w-full {
        width: 100%;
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
      .border-slate-100 {
        border-color: #f1f5f9;
      }
      .border-emerald-200 {
        border-color: #a7f3d0;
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
      .text-slate-500 {
        color: #64748b;
      }
      .text-slate-400 {
        color: #94a3b8;
      }
      .text-emerald-700 {
        color: #047857;
      }
      .text-emerald-800 {
        color: #065f46;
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
      .text-\\[11px\\] {
        font-size: 11px;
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
      .tracking-tight {
        letter-spacing: -0.025em;
      }
      .ml-2 {
        margin-left: 0.5rem;
      }
      .shadow-sm {
        box-shadow: 0 1px 2px 0 rgba(0, 0, 0, 0.05);
      }
    `,
  ],
})
export class DashboardPageComponent implements OnInit {
  readonly dashboardFacade = inject(DashboardFacade);
  readonly topologyFacade = inject(TopologyFacade);

  constructor() {
    // Synchronize audit path with topology when selected test case changes
    effect(() => {
      const tc = this.dashboardFacade.selectedTestCase();
      if (tc) {
        this.topologyFacade.setAuditPath(tc.sourceNodeId, tc.targetId);
      }
    });
  }

  ngOnInit(): void {
    this.reloadAll();
  }

  reloadAll(): void {
    this.dashboardFacade.loadInitialData();
    this.topologyFacade.loadTopology();
  }

  onNodeCardSelected(nodeId: string): void {
    this.dashboardFacade.selectNode(nodeId);
  }

  onTopologyElementSelected(elementId: string | null): void {
    if (!elementId) return;
    if (elementId.startsWith('ESP32:')) {
      const nodeId = elementId.replace('ESP32:', '');
      this.dashboardFacade.selectNode(nodeId);
    }
  }

  onDispatch(): void {
    this.dashboardFacade.dispatchCurrentTest().subscribe();
  }
}
