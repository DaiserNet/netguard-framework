import { ChangeDetectionStrategy, Component } from '@angular/core';

@Component({
  selector: 'app-topology-legend',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="legend-box p-3 bg-white/90 backdrop-blur rounded-lg border border-slate-200 shadow-sm text-xs">
      <h4 class="font-semibold text-slate-800 mb-2 uppercase tracking-wider text-[10px]">Leyenda de Topología</h4>
      <div class="grid grid-cols-2 gap-x-4 gap-y-1.5 text-slate-600">
        <div class="flex items-center gap-2">
          <span class="w-3 h-3 rounded-sm border-2 border-dashed border-slate-400 bg-slate-100"></span>
          <span>Segmento Lógico</span>
        </div>
        <div class="flex items-center gap-2">
          <span class="w-3 h-3 rounded bg-indigo-500"></span>
          <span>Equipo / Servidor</span>
        </div>
        <div class="flex items-center gap-2">
          <span class="w-2.5 h-2.5 rounded-full bg-orange-500"></span>
          <span>Orange Pi (Edge Activo)</span>
        </div>
        <div class="flex items-center gap-2">
          <span class="w-2.5 h-2.5 rounded-full bg-emerald-500"></span>
          <span>ESP32 Activo</span>
        </div>
        <div class="flex items-center gap-2">
          <span class="w-2.5 h-2.5 rounded-full bg-blue-500 animate-pulse"></span>
          <span>ESP32 Ejecutando</span>
        </div>
        <div class="flex items-center gap-2">
          <span class="w-2.5 h-2.5 rounded-full bg-slate-400"></span>
          <span>ESP32 Inactivo</span>
        </div>
        <div class="flex items-center gap-2">
          <span class="w-2.5 h-2.5 rounded-full bg-red-500"></span>
          <span>ESP32 Error</span>
        </div>
      </div>
    </div>
  `,
  styles: [
    `
      .legend-box {
        font-family: inherit;
      }
      .flex {
        display: flex;
      }
      .items-center {
        align-items: center;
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
      .gap-x-4 {
        column-gap: 1rem;
      }
      .gap-y-1\\.5 {
        row-gap: 0.375rem;
      }
      .p-3 {
        padding: 0.75rem;
      }
      .mb-2 {
        margin-bottom: 0.5rem;
      }
      .w-3 {
        width: 0.75rem;
      }
      .h-3 {
        height: 0.75rem;
      }
      .w-2\\.5 {
        width: 0.625rem;
      }
      .h-2\\.5 {
        height: 0.625rem;
      }
      .rounded-sm {
        border-radius: 0.125rem;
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
      .border-2 {
        border-width: 2px;
      }
      .border-dashed {
        border-style: dashed;
      }
      .border-slate-200 {
        border-color: #e2e8f0;
      }
      .border-slate-400 {
        border-color: #94a3b8;
      }
      .bg-white\\/90 {
        background-color: rgba(255, 255, 255, 0.9);
      }
      .bg-slate-100 {
        background-color: #f1f5f9;
      }
      .bg-indigo-500 {
        background-color: #6366f1;
      }
      .bg-orange-500 {
        background-color: #f97316;
        box-shadow: 0 0 0 1px #ea580c;
      }
      .bg-emerald-500 {
        background-color: #10b981;
      }
      .bg-blue-500 {
        background-color: #3b82f6;
      }
      .bg-slate-400 {
        background-color: #94a3b8;
      }
      .bg-red-500 {
        background-color: #ef4444;
      }
      .text-xs {
        font-size: 0.75rem;
      }
      .text-\\[10px\\] {
        font-size: 10px;
      }
      .font-semibold {
        font-weight: 600;
      }
      .uppercase {
        text-transform: uppercase;
      }
      .tracking-wider {
        letter-spacing: 0.05em;
      }
      .text-slate-800 {
        color: #1e293b;
      }
      .text-slate-600 {
        color: #475569;
      }
      .shadow-sm {
        box-shadow: 0 1px 2px 0 rgba(0, 0, 0, 0.05);
      }
    `,
  ],
})
export class TopologyLegendComponent {}
