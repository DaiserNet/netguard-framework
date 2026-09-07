import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { RealtimeEventsFeedComponent } from '../../components/realtime-events-feed/realtime-events-feed.component';

@Component({
  selector: 'app-realtime-page',
  standalone: true,
  imports: [RouterLink, RealtimeEventsFeedComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="realtime-page max-w-7xl mx-auto p-6 space-y-6">
      <!-- Page Header -->
      <div class="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <h1 class="text-2xl font-bold text-slate-900 tracking-tight">
            Monitoreo en Tiempo Real de Auditorías
          </h1>
          <p class="text-xs text-slate-500 mt-1">
            Supervisión continua de eventos de red, telemetría de nodos físicos ESP32 y verificación de políticas de contención.
          </p>
        </div>

        <div class="flex items-center gap-3">
          <a
            routerLink="/dashboard"
            class="px-4 py-2 bg-slate-900 text-white rounded-md text-xs font-medium hover:bg-slate-800 transition-colors flex items-center gap-2"
          >
            <span>&larr; Volver al Dashboard</span>
          </a>
        </div>
      </div>

      <!-- Real-Time Feed Container -->
      <div>
        <app-realtime-events-feed />
      </div>
    </div>
  `,
  styles: [
    `
      .realtime-page {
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
      .border-b {
        border-bottom-width: 1px;
        border-bottom-style: solid;
      }
      .border-slate-200 {
        border-color: #e2e8f0;
      }
      .bg-slate-900 {
        background-color: #0f172a;
      }
      .bg-slate-800:hover {
        background-color: #1e293b;
      }
      .text-white {
        color: #ffffff;
      }
      .text-slate-900 {
        color: #0f172a;
      }
      .text-slate-500 {
        color: #64748b;
      }
      .text-xs {
        font-size: 0.75rem;
      }
      .text-2xl {
        font-size: 1.5rem;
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
      .rounded-md {
        border-radius: 0.375rem;
      }
    `,
  ],
})
export class RealtimePageComponent {}
