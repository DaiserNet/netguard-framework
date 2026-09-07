import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { RealtimeEventsFeedComponent } from '../../components/realtime-events-feed/realtime-events-feed.component';

@Component({
  selector: 'app-realtime-page',
  standalone: true,
  imports: [RouterLink, RealtimeEventsFeedComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="realtime-page">
      <!-- Page Header -->
      <header class="page-header">
        <div class="header-content">
          <div class="header-breadcrumbs">
            <span class="crumb">Auditoría Zero Trust</span>
            <span class="crumb-separator">/</span>
            <span class="crumb active">Telemetría en Vivo</span>
          </div>
          <h1 class="page-title">
            Monitoreo en Tiempo Real de Auditorías
          </h1>
          <p class="page-description">
            Supervisión continua de eventos de red, telemetría de nodos físicos ESP32 y verificación de políticas de contención.
          </p>
        </div>

        <div class="header-actions">
          <a
            routerLink="/dashboard"
            class="btn-back"
          >
            <svg class="back-icon" viewBox="0 0 20 20" fill="currentColor">
              <path fill-rule="evenodd" d="M9.707 16.707a1 1 0 01-1.414 0l-6-6a1 1 0 010-1.414l6-6a1 1 0 011.414 1.414L5.414 9H17a1 1 0 110 2H5.414l4.293 4.293a1 1 0 010 1.414z" clip-rule="evenodd" />
            </svg>
            <span>Volver al Dashboard</span>
          </a>
        </div>
      </header>

      <!-- Real-Time Feed Container -->
      <main class="feed-wrapper">
        <app-realtime-events-feed />
      </main>
    </div>
  `,
  styles: [
    `
      .realtime-page {
        max-width: 80rem;
        margin: 0 auto;
        display: flex;
        flex-direction: column;
        gap: 1.5rem;
      }

      .page-header {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 1.25rem;
        padding-bottom: 1.25rem;
        border-bottom: 1px solid #e2e8f0;
      }

      .header-content {
        display: flex;
        flex-direction: column;
        gap: 0.25rem;
      }

      .header-breadcrumbs {
        display: flex;
        align-items: center;
        gap: 0.5rem;
        font-size: 0.6875rem;
        font-weight: 600;
        text-transform: uppercase;
        letter-spacing: 0.05em;
        color: #64748b;
      }

      .crumb-separator {
        color: #cbd5e1;
      }

      .crumb.active {
        color: #0284c7;
      }

      .page-title {
        margin: 0;
        font-size: 1.5rem;
        font-weight: 800;
        color: #0f172a;
        letter-spacing: -0.025em;
      }

      .page-description {
        margin: 0;
        font-size: 0.8125rem;
        color: #64748b;
        max-width: 48rem;
        line-height: 1.4;
      }

      .header-actions {
        display: flex;
        align-items: center;
        gap: 0.75rem;
      }

      .btn-back {
        display: inline-flex;
        align-items: center;
        gap: 0.5rem;
        padding: 0.5rem 1rem;
        background-color: #0f172a;
        color: #ffffff;
        font-size: 0.75rem;
        font-weight: 600;
        border-radius: 0.5rem;
        text-decoration: none;
        box-shadow: 0 1px 2px rgba(0, 0, 0, 0.05);
        transition: all 0.2s ease;

        &:hover {
          background-color: #1e293b;
          transform: translateY(-1px);
          box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.1);
        }

        .back-icon {
          width: 0.875rem;
          height: 0.875rem;
          transition: transform 0.2s ease;
        }

        &:hover .back-icon {
          transform: translateX(-2px);
        }
      }

      .feed-wrapper {
        width: 100%;
      }
    `,
  ],
})
export class RealtimePageComponent {}
