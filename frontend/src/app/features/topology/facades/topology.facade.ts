import { computed, inject, Injectable, OnDestroy, signal } from '@angular/core';
import { AuthFacade } from '../../../core/auth/facades/auth.facade';
import { isEdgeMockEnabled } from '../../../core/mocks/edge-mock.data';
import { InfrastructureStore } from '../infrastructure/infrastructure.store';
import { Subscription } from 'rxjs';
import { WebSocketService } from '../../../core/realtime/websocket.service';
import { NodeStatusChangedEvent } from '../../nodes/models/node.model';
import { TopologyApiService } from '../data-access/topology-api.service';
import {
  AuditPath,
  isProbeTopologyNode,
  LogicalTopology,
  TopologyEdge,
  TopologyNode,
} from '../models/topology.model';

@Injectable({
  providedIn: 'root',
})
export class TopologyFacade implements OnDestroy {
  private readonly topologyApi = inject(TopologyApiService);
  private readonly wsService = inject(WebSocketService);
  private readonly subscriptions = new Subscription();

  // State Signals
  private readonly topologyState = signal<LogicalTopology>({ nodes: [], edges: [] });
  private readonly isLoadingState = signal<boolean>(false);
  private readonly errorState = signal<string | null>(null);
  private readonly selectedElementIdState = signal<string | null>(null);
  private readonly originNodeIdState = signal<string | null>(null);
  private readonly targetAssetIdState = signal<string | null>(null);

  // Public Readonly Signals
  readonly topology = this.topologyState.asReadonly();
  readonly isLoading = this.isLoadingState.asReadonly();
  readonly error = this.errorState.asReadonly();
  readonly selectedElementId = this.selectedElementIdState.asReadonly();
  readonly originNodeId = this.originNodeIdState.asReadonly();
  readonly targetAssetId = this.targetAssetIdState.asReadonly();

  // Computed Derived Signals
  private readonly auth = inject(AuthFacade);
  private readonly infrastructure = inject(InfrastructureStore);
  private readonly merged = computed(() => this.infrastructure.merge(this.topologyState()));
  readonly nodes = computed<TopologyNode[]>(() => this.merged().nodes);
  readonly edges = computed<TopologyEdge[]>(() => this.merged().edges);

  readonly segments = computed(() =>
    this.nodes().filter((n) => n.kind === 'SEGMENT')
  );

  readonly esp32Nodes = computed(() =>
    this.nodes().filter((n) => isProbeTopologyNode(n))
  );

  readonly assetNodes = computed(() =>
    this.nodes().filter((n) => n.kind === 'ASSET')
  );

  readonly selectedElement = computed<TopologyNode | null>(
    () => this.nodes().find((n) => n.id === this.selectedElementIdState()) ?? null
  );

  readonly originNode = computed<TopologyNode | null>(() => {
    const id = this.originNodeIdState();
    if (!id) return null;
    return this.nodes().find((n) => n.id === id || n.resourceId === id) ?? null;
  });

  readonly originSegment = computed<TopologyNode | null>(() => {
    const orig = this.originNode();
    if (!orig) return null;
    return (
      this.segments().find(
        (s) => s.id === orig.segmentId || s.resourceId === orig.logicalSegment
      ) ?? null
    );
  });

  readonly targetAsset = computed<TopologyNode | null>(() => {
    const id = this.targetAssetIdState();
    if (!id) return null;
    return this.nodes().find((n) => n.id === id || n.resourceId === id) ?? null;
  });

  readonly targetSegment = computed<TopologyNode | null>(() => {
    const target = this.targetAsset();
    if (!target) return null;
    return (
      this.segments().find(
        (s) => s.id === target.segmentId || s.resourceId === target.segmentId
      ) ?? null
    );
  });

  readonly auditPath = computed<AuditPath>(() => ({
    originNodeId: this.originNode()?.resourceId ?? null,
    originSegmentId: this.originSegment()?.resourceId ?? null,
    targetAssetId: this.targetAsset()?.resourceId ?? null,
    targetSegmentId: this.targetSegment()?.resourceId ?? null,
  }));

  constructor() {
    this.initRealtimeListener();
  }

  loadTopology(): void {
    if (this.auth.isDemo() && !isEdgeMockEnabled()) { this.topologyState.set({nodes:[],edges:[]}); this.errorState.set(null); this.isLoadingState.set(false); return; }
    this.isLoadingState.set(true);
    this.errorState.set(null);

    this.subscriptions.add(
      this.topologyApi.getTopology().subscribe({
        next: (topology) => {
          this.topologyState.set(topology);
          this.isLoadingState.set(false);

          // Automatically subscribe to WebSocket room for each ESP32 node
          for (const node of topology.nodes) {
            if (isProbeTopologyNode(node)) {
              this.wsService.subscribeToNode(node.resourceId);
            }
          }
        },
        error: (err) => {
          const message =
            err instanceof Error ? err.message : 'Error al cargar la topología de red';
          this.errorState.set(message);
          this.isLoadingState.set(false);
        },
      })
    );
  }

  selectElement(elementId: string | null): void {
    this.selectedElementIdState.set(elementId);
  }

  setAuditPath(originNodeId: string | null, targetAssetId: string | null): void {
    this.originNodeIdState.set(originNodeId);
    this.targetAssetIdState.set(targetAssetId);
  }

  clearAuditPath(): void {
    this.originNodeIdState.set(null);
    this.targetAssetIdState.set(null);
  }

  handleNodeStatusChanged(event: NodeStatusChangedEvent): void {
    this.topologyState.update((current) => ({
      ...current,
      nodes: current.nodes.map((node) => {
        if (isProbeTopologyNode(node) && node.resourceId === event.nodeId) {
          return {
            ...node,
            status: event.payload.status,
          };
        }
        return node;
      }),
    }));
  }

  private initRealtimeListener(): void {
    this.subscriptions.add(
      this.wsService
        .onEvent<NodeStatusChangedEvent>('node.status.changed')
        .subscribe((event) => {
          this.handleNodeStatusChanged(event);
        })
    );
  }

  ngOnDestroy(): void {
    this.subscriptions.unsubscribe();
  }
}
