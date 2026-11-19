import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { TimeAgoPipe } from '../../../../shared/pipes/time-ago.pipe';
import { Esp32Node } from '../../models/node.model';
import { NodeStatusBadgeComponent } from '../node-status-badge/node-status-badge.component';

@Component({
  selector: 'app-node-card',
  standalone: true,
  imports: [NodeStatusBadgeComponent, TimeAgoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div
      class="node-card p-4 rounded-lg border transition-all cursor-pointer select-none"
      [class.selected]="isSelected()"
      [attr.data-node-id]="node().nodeId"
      role="button"
      tabindex="0"
      [attr.aria-pressed]="isSelected()"
      [attr.aria-label]="'Seleccionar nodo ' + node().nodeId + ', estado ' + node().status"
      (click)="selectNode.emit(node().nodeId)"
      (keydown.enter)="selectNode.emit(node().nodeId)"
      (keydown.space)="$event.preventDefault(); selectNode.emit(node().nodeId)"
    >
      <div class="flex items-start justify-between gap-2 mb-3">
        <div>
          <h3 class="text-base font-semibold text-slate-800 flex items-center gap-2">
            <span class="font-mono">{{ node().nodeId }}</span>
            @if (node().deviceType === 'ORANGE_PI') {
              <span class="orange-pi-chip">ORANGE PI</span>
            }
          </h3>
          <p class="text-xs text-slate-500 mt-0.5 font-mono">v{{ node().firmwareVersion }}</p>
        </div>
        <app-node-status-badge [status]="node().status" />
      </div>

      <div class="grid grid-cols-2 gap-2 text-xs text-slate-600 mb-3">
        <div>
          <span class="text-slate-400 block">IP</span>
          <span class="font-mono font-medium text-slate-700">{{ node().ip }}</span>
        </div>
        <div>
          <span class="text-slate-400 block">Segmento Lógico</span>
          <span class="font-medium text-slate-700">{{ node().logicalSegment }}</span>
        </div>
      </div>

      <div class="flex items-center justify-between text-xs text-slate-500 pt-2 border-t border-slate-100">
        <span>Última actividad:</span>
        <span class="font-medium text-slate-700" [title]="node().lastActivityAt">
          {{ node().lastActivityAt | timeAgo }}
        </span>
      </div>

      @if (node().status === 'ERROR' && node().errorReason) {
        <div class="mt-3 p-2 bg-red-50 border border-red-200 rounded text-xs text-red-700 error-box">
          <span class="font-semibold block mb-0.5">Motivo del error:</span>
          {{ node().errorReason }}
        </div>
      }
    </div>
  `,
  styles: [
    `
      .node-card {
        background-color: #ffffff;
        border-color: #e2e8f0;
        box-shadow: 0 1px 3px rgba(0, 0, 0, 0.05);
      }
      .node-card:hover {
        border-color: #94a3b8;
        transform: translateY(-1px);
        box-shadow: 0 4px 6px rgba(0, 0, 0, 0.08);
      }
      .node-card.selected {
        border-color: #3b82f6;
        box-shadow: 0 0 0 2px rgba(59, 130, 246, 0.2);
        background-color: #f8faff;
      }
      .flex {
        display: flex;
      }
      .items-start {
        align-items: flex-start;
      }
      .items-center {
        align-items: center;
      }
      .justify-between {
        justify-content: space-between;
      }
      .grid {
        display: grid;
      }
      .grid-cols-2 {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
      .gap-2 {
        gap: 0.5rem;
      }
      .p-4 {
        padding: 1rem;
      }
      .p-2 {
        padding: 0.5rem;
      }
      .pt-2 {
        padding-top: 0.5rem;
      }
      .mb-3 {
        margin-bottom: 0.75rem;
      }
      .mt-3 {
        margin-top: 0.75rem;
      }
      .rounded-lg {
        border-radius: 0.5rem;
      }
      .rounded {
        border-radius: 0.25rem;
      }
      .border {
        border-width: 1px;
        border-style: solid;
      }
      .border-t {
        border-top-width: 1px;
        border-top-style: solid;
      }
      .border-slate-100 {
        border-color: #f1f5f9;
      }
      .border-red-200 {
        border-color: #fecaca;
      }
      .bg-red-50 {
        background-color: #fef2f2;
      }
      .text-xs {
        font-size: 0.75rem;
        line-height: 1rem;
      }
      .text-base {
        font-size: 1rem;
        line-height: 1.5rem;
      }
      .font-mono {
        font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      }
      .font-semibold {
        font-weight: 600;
      }
      .font-medium {
        font-weight: 500;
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
      .text-red-700 {
        color: #b91c1c;
      }
      .orange-pi-chip {
        display: inline-block;
        padding: 1px 6px;
        border-radius: 4px;
        font-size: 10px;
        font-weight: 700;
        background-color: #ffedd5;
        color: #c2410c;
        border: 1px solid #f97316;
      }
    `,
  ],
})
export class NodeCardComponent {
  readonly node = input.required<Esp32Node>();
  readonly isSelected = input<boolean>(false);
  readonly selectNode = output<string>();
}
