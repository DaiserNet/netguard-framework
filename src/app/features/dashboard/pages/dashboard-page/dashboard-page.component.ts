import { ChangeDetectionStrategy, Component, computed, effect, inject, OnInit } from '@angular/core';
import { NodeCardComponent } from '../../../nodes/components/node-card/node-card.component';
import { TopologyGraphComponent } from '../../../topology/components/topology-graph/topology-graph.component';
import { TopologyFacade } from '../../../topology/facades/topology.facade';
import { RealtimeEventsFeedComponent } from '../../../realtime/components/realtime-events-feed/realtime-events-feed.component';
import { ExecutionProgressTrackerComponent } from '../../components/execution-progress-tracker/execution-progress-tracker.component';
import { OrderTestPanelComponent } from '../../components/order-test-panel/order-test-panel.component';
import { RouterLink } from '@angular/router';
import { IconComponent } from '../../../../shared/components/icon/icon.component';
import { WebSocketService } from '../../../../core/realtime/websocket.service';
import { RealtimeEventsFacade } from '../../../realtime/facades/realtime-events.facade';
import { DashboardFacade } from '../../facades/dashboard.facade';

@Component({
  selector: 'app-dashboard-page',
  standalone: true,
  imports: [
    RouterLink,
    IconComponent,
    TopologyGraphComponent,
    NodeCardComponent,
    OrderTestPanelComponent,
    ExecutionProgressTrackerComponent,
    RealtimeEventsFeedComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './dashboard-page.component.html',
  styleUrl: './dashboard-page.component.scss',
})
export class DashboardPageComponent implements OnInit {
  readonly dashboardFacade = inject(DashboardFacade);
  readonly topologyFacade = inject(TopologyFacade);

  readonly wsService = inject(WebSocketService);
  readonly eventsFacade = inject(RealtimeEventsFacade);
  readonly isRefreshing = computed(() => this.dashboardFacade.nodesFacade.isLoading() || this.topologyFacade.isLoading());
  readonly latestEvaluation = computed(() => [...this.eventsFacade.records()]
    .filter(record => record.evaluation !== null)
    .sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp))[0]?.evaluation ?? null);
  readonly evaluationLabel = computed(() => {
    switch (this.latestEvaluation()) {
      case 'PASS': return 'Conforme';
      case 'FAIL': return 'Brecha detectada';
      case 'ERROR': return 'Error';
      default: return 'Sin resultados';
    }
  });

  constructor() {
    // Synchronize audit path with topology when selected test case changes
    effect(() => {
      const tc = this.dashboardFacade.selectedTestCase();
      this.topologyFacade.setAuditPath(tc?.sourceNodeId ?? null, tc?.targetId ?? null);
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
    this.topologyFacade.selectElement(elementId);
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
