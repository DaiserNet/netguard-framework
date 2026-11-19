import {
  ChangeDetectionStrategy,
  Component,
  input,
  output,
} from '@angular/core';
import { NodeStatusBadgeComponent } from '../../../nodes/components/node-status-badge/node-status-badge.component';
import { isOrangePiTopologyNode, isProbeTopologyNode, TopologyNode } from '../../models/topology.model';

@Component({
  selector: 'app-topology-details-panel',
  standalone: true,
  imports: [NodeStatusBadgeComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (element(); as el) {
      <div class="details-panel p-4 bg-white rounded-lg border border-slate-200 shadow-md">
        <!-- Header -->
        <div class="flex items-start justify-between gap-2 pb-3 border-b border-slate-100">
          <div>
            <span class="text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 rounded" [class]="kindBadgeClass(el)">
              {{ isOrangePi(el) ? 'ORANGE_PI' : el.kind }}
            </span>
            <h3 class="text-base font-bold text-slate-900 mt-1 font-mono">
              {{ el.label }}
            </h3>
          </div>
          <button
            type="button"
            (click)="close.emit()"
            class="text-slate-400 hover:text-slate-600 text-lg leading-none p-1"
            title="Cerrar panel"
            aria-label="Cerrar panel de detalles"
          >
            &times;
          </button>
        </div>

        <!-- Details Grid -->
        <div class="grid grid-cols-1 gap-2.5 py-3 text-xs">
          <div>
            <span class="text-slate-400 block font-medium">Identificador</span>
            <span class="font-mono text-slate-800 font-semibold">{{ el.resourceId }}</span>
          </div>

          <div>
            <span class="text-slate-400 block font-medium">Tipo</span>
            <span class="text-slate-700 font-medium">{{ el.type ?? 'N/A' }}</span>
          </div>

          @if (el.kind !== 'SEGMENT') {
            <div>
              <span class="text-slate-400 block font-medium">Segmento Lógico</span>
              <span class="text-slate-700 font-medium font-mono">
                {{ el.logicalSegment ?? el.segmentId ?? 'Sin asignar' }}
              </span>
            </div>
          }

          @if (el.ip) {
            <div>
              <span class="text-slate-400 block font-medium">Dirección IP</span>
              <span class="font-mono text-slate-700 font-medium">{{ el.ip }}</span>
            </div>
          }

          @if (el.cidr) {
            <div>
              <span class="text-slate-400 block font-medium">Rango CIDR</span>
              <span class="font-mono text-slate-700 font-medium">{{ el.cidr }}</span>
            </div>
          }

          @if (isProbe(el) && el.status) {
            <div>
              <span class="text-slate-400 block font-medium mb-1">Estado Operativo</span>
              <app-node-status-badge [status]="el.status" />
            </div>
          }
        </div>

        <!-- Audit Path Quick Actions -->
        <div class="pt-3 border-t border-slate-100 flex flex-col gap-2">
          @if (isProbe(el)) {
            <button
              type="button"
              (click)="setAsOrigin.emit(el.resourceId)"
              [class]="isOrangePi(el) ? 'w-full py-1.5 px-3 bg-orange-600 hover:bg-orange-700 text-white rounded text-xs font-medium transition-colors' : 'w-full py-1.5 px-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded text-xs font-medium transition-colors'"
            >
              Fijar como Origen de Auditoría
            </button>
          }

          @if (el.kind === 'ASSET') {
            <button
              type="button"
              (click)="setAsTarget.emit(el.resourceId)"
              class="w-full py-1.5 px-3 bg-indigo-600 hover:bg-indigo-700 text-white rounded text-xs font-medium transition-colors"
            >
              Fijar como Destino de Auditoría
            </button>
          }
        </div>
      </div>
    }
  `,
  styles: [
    `
      .flex {
        display: flex;
      }
      .flex-col {
        flex-direction: column;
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
      .gap-2\\.5 {
        gap: 0.625rem;
      }
      .p-4 {
        padding: 1rem;
      }
      .p-1 {
        padding: 0.25rem;
      }
      .pb-3 {
        padding-bottom: 0.75rem;
      }
      .py-3 {
        padding-top: 0.75rem;
        padding-bottom: 0.75rem;
      }
      .pt-3 {
        padding-top: 0.75rem;
      }
      .px-2 {
        padding-left: 0.5rem;
        padding-right: 0.5rem;
      }
      .py-0\\.5 {
        padding-top: 0.125rem;
        padding-bottom: 0.125rem;
      }
      .py-1\\.5 {
        padding-top: 0.375rem;
        padding-bottom: 0.375rem;
      }
      .px-3 {
        padding-left: 0.75rem;
        padding-right: 0.75rem;
      }
      .w-full {
        width: 100%;
      }
      .rounded {
        border-radius: 0.25rem;
      }
      .rounded-lg {
        border-radius: 0.5rem;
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
      .border-slate-100 {
        border-color: #f1f5f9;
      }
      .bg-white {
        background-color: #ffffff;
      }
      .bg-orange-600 {
        background-color: #ea580c;
      }
      .bg-orange-700:hover {
        background-color: #c2410c;
      }
      .bg-emerald-600 {
        background-color: #059669;
      }
      .bg-emerald-700:hover {
        background-color: #047857;
      }
      .bg-indigo-600 {
        background-color: #4f46e5;
      }
      .bg-indigo-700:hover {
        background-color: #4338ca;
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
      .text-slate-400 {
        color: #94a3b8;
      }
      .text-xs {
        font-size: 0.75rem;
      }
      .text-sm {
        font-size: 0.875rem;
      }
      .text-base {
        font-size: 1rem;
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
      .shadow-md {
        box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.1), 0 2px 4px -1px rgba(0, 0, 0, 0.06);
      }
      .kind-segment {
        background-color: #f1f5f9;
        color: #475569;
      }
      .kind-asset {
        background-color: #e0e7ff;
        color: #3730a3;
      }
      .kind-esp32 {
        background-color: #d1fae5;
        color: #065f46;
      }
      .kind-orange-pi {
        background-color: #ffedd5;
        color: #c2410c;
        border: 1px solid #f97316;
      }
    `,
  ],
})
export class TopologyDetailsPanelComponent {
  readonly element = input<TopologyNode | null>(null);
  readonly close = output<void>();
  readonly setAsOrigin = output<string>();
  readonly setAsTarget = output<string>();

  readonly isOrangePi = isOrangePiTopologyNode;
  readonly isProbe = isProbeTopologyNode;

  kindBadgeClass(node: TopologyNode): string {
    if (isOrangePiTopologyNode(node)) {
      return 'kind-orange-pi';
    }
    switch (node.kind) {
      case 'SEGMENT':
        return 'kind-segment';
      case 'ASSET':
        return 'kind-asset';
      case 'ESP32':
        return 'kind-esp32';
      default:
        return 'kind-segment';
    }
  }
}
