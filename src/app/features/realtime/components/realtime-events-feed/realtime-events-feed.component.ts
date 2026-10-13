import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { WebSocketService } from '../../../../core/realtime/websocket.service';
import { RealtimeEventsFacade } from '../../facades/realtime-events.facade';
import { RealtimeEventCardComponent } from '../realtime-event-card/realtime-event-card.component';

@Component({
  selector: 'app-realtime-events-feed',
  standalone: true,
  imports: [FormsModule, RealtimeEventCardComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="realtime-feed" [class.disconnected]="!isConnected()">
      <!-- Feed Header with Live Pulse -->
      <div class="feed-header">
        <div class="header-info">
          <div class="title-row">
            <div class="live-indicator">
              <span class="pulse-ring"></span>
              <span class="pulse-core"></span>
            </div>
            <h2 class="feed-title">Registro de la sesión</h2>
            <span class="socket-badge" role="status">{{ isConnected() ? 'En vivo' : 'Reconectando' }}</span>
          </div>
          <p class="feed-subtitle">
            Sigue las ejecuciones y sus resultados a medida que llegan desde los nodos ESP32.
          </p>
        </div>

        <div class="header-actions">
          @if (facade.records().length > 0) {
            <button
              type="button"
              (click)="facade.clearRecords()"
              class="btn-clear"
              title="Borrar los eventos capturados en esta sesión"
            >
              <svg class="action-icon" viewBox="0 0 20 20" fill="currentColor">
                <path fill-rule="evenodd" d="M9 2a1 1 0 00-.894.553L7.382 4H4a1 1 0 000 2v10a2 2 0 002 2h8a2 2 0 002-2V6a1 1 0 100-2h-3.382l-.724-1.447A1 1 0 0011 2H9zM7 8a1 1 0 012 0v6a1 1 0 11-2 0V8zm5-1a1 1 0 00-1 1v6a1 1 0 102 0V8a1 1 0 00-1-1z" clip-rule="evenodd" />
              </svg>
              <span>Limpiar sesión</span>
            </button>
          }
        </div>
      </div>

      <!-- KPI Summary Counters -->
      <div class="kpi-grid">
        <!-- Total -->
        <div class="kpi-card card-total">
          <div class="kpi-header">
            <span class="kpi-title">Eventos recibidos</span>
            <div class="kpi-icon-wrap total-icon">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />
              </svg>
            </div>
          </div>
          <div class="kpi-body">
            <span class="kpi-value font-mono" data-testid="total-count">
              {{ facade.totalCount() }}
            </span>
            <span class="kpi-hint">Capturados en sesión</span>
          </div>
        </div>

        <!-- PASS -->
        <div class="kpi-card card-pass">
          <div class="kpi-header">
            <span class="kpi-title">Aprobados (PASS)</span>
            <div class="kpi-icon-wrap pass-icon">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                <path d="M9 12l2 2 4-4" />
              </svg>
            </div>
          </div>
          <div class="kpi-body">
            <span class="kpi-value font-mono" data-testid="pass-count">
              {{ facade.passCount() }}
            </span>
            <span class="kpi-hint">Políticas respetadas</span>
          </div>
        </div>

        <!-- FAIL -->
        <div class="kpi-card card-fail">
          <div class="kpi-header">
            <span class="kpi-title">Brechas (FAIL)</span>
            <div class="kpi-icon-wrap fail-icon">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
                <line x1="12" y1="9" x2="12" y2="13" />
                <line x1="12" y1="17" x2="12.01" y2="17" />
              </svg>
            </div>
          </div>
          <div class="kpi-body">
            <span class="kpi-value font-mono" data-testid="fail-count">
              {{ facade.failCount() }}
            </span>
            <span class="kpi-hint">Políticas incumplidas</span>
          </div>
        </div>

        <!-- ERROR -->
        <div class="kpi-card card-error">
          <div class="kpi-header">
            <span class="kpi-title">Errores (ERROR)</span>
            <div class="kpi-icon-wrap error-icon">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <circle cx="12" cy="12" r="10" />
                <line x1="12" y1="8" x2="12" y2="12" />
                <line x1="12" y1="16" x2="12.01" y2="16" />
              </svg>
            </div>
          </div>
          <div class="kpi-body">
            <span class="kpi-value font-mono" data-testid="error-count">
              {{ facade.errorCount() }}
            </span>
            <span class="kpi-hint">Pruebas con error</span>
          </div>
        </div>
      </div>

      <!-- Filter Controls Toolbar -->
      <div class="filter-toolbar">
        <!-- Search by Audit / Node -->
        <div class="search-box">
          <svg class="search-icon" viewBox="0 0 20 20" fill="currentColor">
            <path fill-rule="evenodd" d="M8 4a4 4 0 100 8 4 4 0 000-8zM2 8a6 6 0 1110.89 3.476l4.817 4.817a1 1 0 01-1.414 1.414l-4.816-4.816A6 6 0 012 8z" clip-rule="evenodd" />
          </svg>
          <input
            type="text"
            [ngModel]="searchQuery"
            (ngModelChange)="onSearchChange($event)"
            placeholder="Buscar auditoría o nodo..." aria-label="Buscar por auditoría o nodo"
            class="search-input font-mono"
            data-testid="search-input"
          />
          @if (searchQuery) {
            <button type="button" (click)="onSearchChange('')" class="clear-search-btn" title="Limpiar búsqueda" aria-label="Limpiar búsqueda">
              &times;
            </button>
          }
        </div>

        <!-- Toolbar Group: Filters and Time -->
        <div class="toolbar-controls">
          <!-- Evaluation Filter Buttons -->
          <div class="filter-group">
            <span class="filter-label">Resultado:</span>
            <div class="pills-container" role="group" aria-label="Filtrar por resultado">
              <button
                type="button"
                (click)="facade.setEvaluationFilter('ALL')" [attr.aria-pressed]="facade.filterEvaluation() === 'ALL'"
                [class.active-filter]="facade.filterEvaluation() === 'ALL'"
                class="filter-pill"
              >
                Todos
              </button>
              <button
                type="button"
                (click)="facade.setEvaluationFilter('PASS')" [attr.aria-pressed]="facade.filterEvaluation() === 'PASS'"
                [class.active-pass]="facade.filterEvaluation() === 'PASS'"
                class="filter-pill"
              >
                PASS
              </button>
              <button
                type="button"
                (click)="facade.setEvaluationFilter('FAIL')" [attr.aria-pressed]="facade.filterEvaluation() === 'FAIL'"
                [class.active-fail]="facade.filterEvaluation() === 'FAIL'"
                class="filter-pill"
              >
                FAIL
              </button>
              <button
                type="button"
                (click)="facade.setEvaluationFilter('ERROR')" [attr.aria-pressed]="facade.filterEvaluation() === 'ERROR'"
                [class.active-error]="facade.filterEvaluation() === 'ERROR'"
                class="filter-pill"
              >
                ERROR
              </button>
            </div>
          </div>

          <!-- Time Range Select -->
          <div class="time-group">
            <svg class="time-select-icon" viewBox="0 0 20 20" fill="currentColor">
              <path fill-rule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm1-12a1 1 0 10-2 0v4a1 1 0 00.293.707l2.828 2.829a1 1 0 101.415-1.415L11 9.586V6z" clip-rule="evenodd" />
            </svg>
            <span class="time-label">Tiempo:</span>
            <select
              [ngModel]="facade.filterTimeRange()"
              (ngModelChange)="facade.setTimeRangeFilter($event)"
              class="time-select"
              data-testid="timerange-select" aria-label="Rango de tiempo"
            >
              <option value="all">Todo</option>
              <option value="15m">Últimos 15m</option>
              <option value="1h">Última 1h</option>
              <option value="24h">Últimas 24h</option>
            </select>
          </div>

          <!-- Clear Filters Button -->
          @if (facade.filterSearch() || facade.filterAuditId() || facade.filterNodeId() || facade.filterEvaluation() !== 'ALL' || facade.filterTimeRange() !== 'all') {
            <button
              type="button"
              (click)="resetFilters()"
              class="btn-reset"
              data-testid="reset-filters-btn"
            >
              <svg class="reset-icon" viewBox="0 0 20 20" fill="currentColor">
                <path fill-rule="evenodd" d="M4 2a1 1 0 011 1v2.101a7.002 7.002 0 0111.601 2.566 1 1 0 11-1.885.666A5.002 5.002 0 005.999 7H9a1 1 0 010 2H4a1 1 0 01-1-1V3a1 1 0 011-1zm.008 9.057a1 1 0 011.276.61A5.002 5.002 0 0014.001 13H11a1 1 0 110-2h5a1 1 0 011 1v5a1 1 0 11-2 0v-2.101a7.002 7.002 0 01-11.601-2.566 1 1 0 01.61-1.276z" clip-rule="evenodd" />
              </svg>
              <span>Restablecer</span>
            </button>
          }
        </div>
      </div>

      @if (!isConnected()) {
        <p class="connection-notice" role="status">Conexión interrumpida. Intentando reconectar automáticamente. Los eventos recibidos se conservan en esta sesión.</p>
      }
      <div class="results-summary" aria-live="polite" aria-atomic="true">
        <span>Mostrando {{ displayedRecords().length }} de {{ facade.filteredRecords().length }} eventos coincidentes</span>
        <span>Registro de esta sesión</span>
      </div>
      <!-- Events List Feed -->
      <div class="events-feed-list" [style.maxHeight]="maxHeight()" [class.overflow-scroll]="maxHeight() !== 'none'">
        @for (record of displayedRecords(); track record.executionId) {
          <app-realtime-event-card [record]="record" />
        } @empty {
          <div class="empty-state-card">
            @if (facade.records().length === 0) {
              <div class="radar-wrap">
                <svg class="radar-svg" viewBox="0 0 100 100" fill="none">
                  <circle cx="50" cy="50" r="45" stroke="#cbd5e1" stroke-dasharray="3 3" stroke-width="1" />
                  <circle cx="50" cy="50" r="30" stroke="#cbd5e1" stroke-dasharray="3 3" stroke-width="1" />
                  <circle cx="50" cy="50" r="15" stroke="#cbd5e1" stroke-dasharray="3 3" stroke-width="1" />
                  <line x1="5" y1="50" x2="95" y2="50" stroke="#e2e8f0" stroke-width="1" />
                  <line x1="50" y1="5" x2="50" y2="95" stroke="#e2e8f0" stroke-width="1" />
                  <circle cx="50" cy="50" r="4" fill="#10b981" />
                  <circle cx="68" cy="32" r="3" fill="#0284c7" />
                  <circle cx="34" cy="72" r="3" fill="#0284c7" />
                  <path d="M50 50 L50 5 A45 45 0 0 1 95 50 Z" fill="url(#radarSweep)" opacity="0.35" class="radar-sweep" />
                  <defs>
                    <linearGradient id="radarSweep" x1="0%" y1="0%" x2="100%" y2="100%">
                      <stop offset="0%" stop-color="#10b981" stop-opacity="0" />
                      <stop offset="100%" stop-color="#10b981" stop-opacity="0.8" />
                    </linearGradient>
                  </defs>
                </svg>

                <div class="live-status-pill">
                  <span class="ping-dot"></span>
                  <span>{{ isConnected() ? 'Conexión activa' : 'Esperando conexión' }}</span>
                </div>
                <h3 class="empty-title">{{ isConnected() ? 'Esperando eventos' : 'Reconectando al canal de eventos' }}</h3>
                <p class="empty-description">
                  {{ isConnected() ? 'Ejecuta una prueba desde el dashboard. Sus avances y resultados aparecerán aquí automáticamente.' : 'Los eventos nuevos aparecerán cuando se restablezca la conexión.' }}
                </p>
              </div>
            } @else {
              <div class="empty-filter-wrap">
                <div class="filter-empty-icon">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <circle cx="11" cy="11" r="8" />
                    <line x1="21" y1="21" x2="16.65" y2="16.65" />
                    <line x1="8" y1="11" x2="14" y2="11" />
                  </svg>
                </div>
                <p class="empty-filter-title">No hay eventos coincidentes con el filtro actual.</p>
                <p class="empty-filter-hint">Prueba ajustando los parámetros de búsqueda o el rango de tiempo seleccionado.</p>
                <button
                  type="button"
                  (click)="resetFilters()"
                  class="btn-clear-filters"
                >
                  Limpiar filtros
                </button>
              </div>
            }
          </div>
        }
      </div>
    </div>
  `,
  styles: [
    `
      :host {
        display: block;
      }
    `,
  ],
})
export class RealtimeEventsFeedComponent {
  readonly facade = inject(RealtimeEventsFacade);
  readonly isConnected = inject(WebSocketService).isConnected;

  readonly maxHeight = input<string>('none');
  readonly maxDisplayItems = input<number>(50);

  get searchQuery(): string {
    return this.facade.filterSearch();
  }

  displayedRecords() {
    const list = this.facade.filteredRecords();
    const max = this.maxDisplayItems();
    return list.slice(0, max);
  }

  onSearchChange(val: string): void {
    this.facade.setSearchFilter(val);
  }

  resetFilters(): void {
    this.facade.clearFilters();
  }
}
