import { computed, inject, Injectable, OnDestroy, signal } from '@angular/core';
import { Subscription } from 'rxjs';
import { WebSocketService } from '../../../core/realtime/websocket.service';
import { NodesApiService } from '../data-access/nodes-api.service';
import { Esp32Node, NodeStatusChangedEvent } from '../models/node.model';

@Injectable({
  providedIn: 'root',
})
export class NodesFacade implements OnDestroy {
  private readonly nodesApi = inject(NodesApiService);
  private readonly wsService = inject(WebSocketService);
  private readonly subscriptions = new Subscription();

  // Primary State Signals
  private readonly nodesState = signal<Esp32Node[]>([]);
  private readonly isLoadingState = signal<boolean>(false);
  private readonly errorState = signal<string | null>(null);
  private readonly selectedNodeIdState = signal<string | null>(null);

  // Public Readonly Signals
  readonly nodes = this.nodesState.asReadonly();
  readonly isLoading = this.isLoadingState.asReadonly();
  readonly error = this.errorState.asReadonly();
  readonly selectedNodeId = this.selectedNodeIdState.asReadonly();

  // Computed Derived Signals
  readonly selectedNode = computed(
    () => this.nodesState().find((n) => n.nodeId === this.selectedNodeIdState()) ?? null
  );

  readonly activeNodes = computed(() =>
    this.nodesState().filter((n) => n.status === 'ACTIVE')
  );

  readonly executingNodes = computed(() =>
    this.nodesState().filter((n) => n.status === 'EXECUTING')
  );

  readonly inactiveNodes = computed(() =>
    this.nodesState().filter((n) => n.status === 'INACTIVE')
  );

  readonly errorNodes = computed(() =>
    this.nodesState().filter((n) => n.status === 'ERROR')
  );

  readonly totalCount = computed(() => this.nodesState().length);

  constructor() {
    this.initRealtimeListener();
  }

  loadNodes(): void {
    this.isLoadingState.set(true);
    this.errorState.set(null);

    this.subscriptions.add(
      this.nodesApi.getNodes().subscribe({
        next: (nodes) => {
          this.nodesState.set(nodes);
          this.isLoadingState.set(false);
          // Subscribe to WebSocket updates for each registered node
          for (const node of nodes) {
            this.wsService.subscribeToNode(node.nodeId);
          }
        },
        error: (err) => {
          const message =
            err instanceof Error ? err.message : 'Error al cargar los nodos ESP32';
          this.errorState.set(message);
          this.isLoadingState.set(false);
        },
      })
    );
  }

  selectNode(nodeId: string | null): void {
    this.selectedNodeIdState.set(nodeId);
  }

  handleStatusChanged(event: NodeStatusChangedEvent): void {
    this.nodesState.update((current) =>
      current.map((node) => {
        if (node.nodeId !== event.nodeId) {
          return node;
        }
        return {
          ...node,
          status: event.payload.status,
          lastActivityAt: event.payload.lastActivityAt ?? event.occurredAt,
          nodeType: event.payload.nodeType ?? node.nodeType,
          capabilities: event.payload.capabilities ?? node.capabilities,
          errorReason: event.payload.errorReason === undefined ? node.errorReason : event.payload.errorReason,
        };
      })
    );
  }

  private initRealtimeListener(): void {
    this.subscriptions.add(
      this.wsService
        .onEvent<NodeStatusChangedEvent>('node.status.changed')
        .subscribe((event) => {
          this.handleStatusChanged(event);
        })
    );
  }

  ngOnDestroy(): void {
    this.subscriptions.unsubscribe();
  }
}
