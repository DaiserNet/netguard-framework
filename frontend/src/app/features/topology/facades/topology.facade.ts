import { computed, inject, Injectable, OnDestroy, signal } from '@angular/core';
import { AuthFacade } from '../../../core/auth/facades/auth.facade';
import { InfrastructureStore } from '../infrastructure/infrastructure.store';
import { Subscription } from 'rxjs';
import { WebSocketService } from '../../../core/realtime/websocket.service';
import { ExecutionStatusChangedEvent } from '../../dashboard/models/execution.model';
import { NodeStatus, NodeStatusChangedEvent } from '../../nodes/models/node.model';
import { AuditEvaluatedEvent } from '../../realtime/models/realtime-event.model';
import { TopologyApiService } from '../data-access/topology-api.service';
import {
  AuditPath,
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
    this.nodes().filter((n) => n.kind === 'ESP32')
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
        (s) => s.id === orig.segmentId || s.resourceId === orig.logicalSegment || s.resourceId === orig.segmentId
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
    if (this.auth.isDemo()) { this.topologyState.set({nodes:[],edges:[]}); this.errorState.set(null); this.isLoadingState.set(false); return; }
    this.isLoadingState.set(true);
    this.errorState.set(null);

    this.subscriptions.add(
      this.topologyApi.getTopology().subscribe({
        next: (topology) => {
          this.topologyState.set(topology);
          this.isLoadingState.set(false);

          // Automatically subscribe to WebSocket room for each ESP32 node
          for (const node of topology.nodes) {
            if (node.kind === 'ESP32') {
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
    if (!event?.nodeId || !event?.payload?.status) return;
    this.updateEsp32NodeStatus(event.nodeId, event.payload.status);
  }

  handleExecutionStatusChanged(event: ExecutionStatusChangedEvent): void {
    if (!event?.nodeId || !event?.payload?.status) return;
    const execStatus = event.payload.status;
    let mappedNodeStatus: NodeStatus | null = null;

    if (execStatus === 'SENT' || execStatus === 'RECEIVED' || execStatus === 'RUNNING') {
      mappedNodeStatus = 'EXECUTING';
    } else if (execStatus === 'COMPLETED') {
      mappedNodeStatus = 'ACTIVE';
    } else if (execStatus === 'ERROR') {
      mappedNodeStatus = 'ERROR';
    }

    if (mappedNodeStatus) {
      this.updateEsp32NodeStatus(event.nodeId, mappedNodeStatus);
    }
  }

  handleAuditEvaluated(event: AuditEvaluatedEvent): void {
    if (!event?.nodeId || !event?.payload) return;
    const nextStatus: NodeStatus =
      event.payload.status === 'ERROR' || event.payload.evaluation === 'ERROR'
        ? 'ERROR'
        : 'ACTIVE';
    this.updateEsp32NodeStatus(event.nodeId, nextStatus);
  }

  private updateEsp32NodeStatus(nodeId: string, status: NodeStatus): void {
    this.topologyState.update((current) => ({
      ...current,
      nodes: current.nodes.map((node) => {
        if (node.kind === 'ESP32' && (node.resourceId === nodeId || node.id === `ESP32:${nodeId}`)) {
          return {
            ...node,
            status,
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
          if (!event?.eventType || event.eventType === 'node.status.changed') {
            this.handleNodeStatusChanged(event);
          }
        })
    );

    this.subscriptions.add(
      this.wsService
        .onEvent<ExecutionStatusChangedEvent>('execution.status.changed')
        .subscribe((event) => {
          if (event?.eventType === 'execution.status.changed') {
            this.handleExecutionStatusChanged(event);
          }
        })
    );

    this.subscriptions.add(
      this.wsService
        .onEvent<AuditEvaluatedEvent>('audit.evaluated')
        .subscribe((event) => {
          if (event?.eventType === 'audit.evaluated') {
            this.handleAuditEvaluated(event);
          }
        })
    );
  }

  ngOnDestroy(): void {
    this.subscriptions.unsubscribe();
  }
}
