import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  effect,
  ElementRef,
  input,
  OnDestroy,
  output,
  viewChild,
} from '@angular/core';
import cytoscape, { Core, EdgeDefinition, NodeDefinition, NodeSingular } from 'cytoscape';
import {
  AuditPath,
  TopologyEdge,
  TopologyNode,
} from '../../models/topology.model';

@Component({
  selector: 'app-topology-graph',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="graph-container relative w-full h-full bg-slate-50 rounded-lg overflow-hidden border border-slate-200" [class.dark-graph]="darkMode()">
      <div #cyContainer class="cy-canvas w-full h-full"></div>

      <!-- Canvas Quick Controls -->
      <div class="absolute bottom-4 right-4 flex items-center gap-1.5 bg-white/95 backdrop-blur p-1 rounded-md border border-slate-200 shadow-sm z-10">
        <button
          type="button"
          (click)="fitGraph()"
          class="px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded transition-colors"
          title="Ajustar vista completa"
        >
          Ajustar
        </button>
        <button
          type="button"
          (click)="zoomIn()"
          class="w-6 h-6 flex items-center justify-center text-xs font-bold text-slate-700 hover:bg-slate-100 rounded transition-colors"
          title="Acercar"
          aria-label="Acercar mapa"
        >
          +
        </button>
        <button
          type="button"
          (click)="zoomOut()"
          class="w-6 h-6 flex items-center justify-center text-xs font-bold text-slate-700 hover:bg-slate-100 rounded transition-colors"
          title="Alejar"
          aria-label="Alejar mapa"
        >
          -
        </button>
      </div>
    </div>
  `,
  styles: [
    `
      :host {
        display: block;
        width: 100%;
        height: 100%;
      }
      .graph-container {
        width: 100%;
        height: 100%;
        min-height: 520px;
      }
      .cy-canvas {
        width: 100%;
        height: 100%;
        min-height: 520px;
      }
      .graph-container.dark-graph { min-height: 0; background: #192a3d; border-color: #2a3b50; border-radius: 8px; }
      .dark-graph .cy-canvas { min-height: 0; }
      .dark-graph .absolute { background: #111e30; border-color: #2a3b50; }
      .dark-graph button { color: #a7b7ca; background: transparent; border: none; border-radius: 4px; min-width: 32px; min-height: 32px; cursor: pointer; }
      .dark-graph button:hover { color: #67ddeb; }
      .relative {
        position: relative;
      }
      .absolute {
        position: absolute;
      }
      .bottom-4 {
        bottom: 1rem;
      }
      .right-4 {
        right: 1rem;
      }
      .z-10 {
        z-index: 10;
      }
      .w-full {
        width: 100%;
      }
      .h-full {
        height: 100%;
      }
      .w-6 {
        width: 1.5rem;
      }
      .h-6 {
        height: 1.5rem;
      }
      .flex {
        display: flex;
      }
      .items-center {
        align-items: center;
      }
      .justify-center {
        justify-content: center;
      }
      .gap-1\\.5 {
        gap: 0.375rem;
      }
      .p-1 {
        padding: 0.25rem;
      }
      .px-2\\.5 {
        padding-left: 0.625rem;
        padding-right: 0.625rem;
      }
      .py-1 {
        padding-top: 0.25rem;
        padding-bottom: 0.25rem;
      }
      .rounded-md {
        border-radius: 0.375rem;
      }
      .rounded {
        border-radius: 0.25rem;
      }
      .border {
        border: 1px solid #e2e8f0;
      }
      .bg-white\\/95 {
        background-color: rgba(255, 255, 255, 0.95);
      }
      .bg-slate-50 {
        background-color: #f8fafc;
      }
      .text-slate-700 {
        color: #334155;
      }
      .text-xs {
        font-size: 0.75rem;
      }
      .shadow-sm {
        box-shadow: 0 1px 2px 0 rgba(0, 0, 0, 0.05);
      }
      .overflow-hidden {
        overflow: hidden;
      }
    `,
  ],
})
export class TopologyGraphComponent implements AfterViewInit, OnDestroy {
  readonly cyContainer = viewChild<ElementRef<HTMLDivElement>>('cyContainer');

  readonly nodes = input.required<TopologyNode[]>();
  readonly edges = input.required<TopologyEdge[]>();
  readonly selectedElementId = input<string | null>(null);
  readonly auditPath = input<AuditPath | null>(null);
  readonly darkMode = input(false);

  readonly elementSelected = output<string | null>();

  private cy: Core | null = null;
  private isInitialized = false;
  private renderedStructureKey: string | null = null;
  private resizeObserver: ResizeObserver | null = null;

  constructor() {
    // Effect to synchronize graph data when nodes or edges change
    effect(() => {
      const nodeList = this.nodes();
      const edgeList = this.edges();
      if (this.isInitialized && this.cy) {
        this.syncGraphData(nodeList, edgeList);
      }
    });

    // Effect to update highlights when auditPath or selection changes
    effect(() => {
      const path = this.auditPath();
      const selectedId = this.selectedElementId();
      if (this.isInitialized && this.cy) {
        this.applyHighlights(path, selectedId);
      }
    });
  }

  ngAfterViewInit(): void {
    const container = this.cyContainer()?.nativeElement;
    if (!container) return;

    this.initCytoscape(container);
    this.isInitialized = true;
    this.syncGraphData(this.nodes(), this.edges());
    this.applyHighlights(this.auditPath(), this.selectedElementId());

    if (typeof ResizeObserver !== 'undefined' && container) {
      this.resizeObserver = new ResizeObserver(() => {
        if (this.cy && this.isInitialized) {
          this.cy.resize();
          this.fitGraph();
        }
      });
      this.resizeObserver.observe(container);
    }
  }

  getCytoscapeInstance(): Core | null {
    return this.cy;
  }

  fitGraph(): void {
    this.cy?.fit(undefined, 40);
  }

  zoomIn(): void {
    if (!this.cy) return;
    this.cy.zoom({
      level: this.cy.zoom() * 1.2,
      renderedPosition: { x: this.cy.width() / 2, y: this.cy.height() / 2 },
    });
  }

  zoomOut(): void {
    if (!this.cy) return;
    this.cy.zoom({
      level: this.cy.zoom() * 0.8,
      renderedPosition: { x: this.cy.width() / 2, y: this.cy.height() / 2 },
    });
  }

  private initCytoscape(container: HTMLElement): void {
    let hasCanvas2D: boolean;
    try {
      const testCanvas = document.createElement('canvas');
      hasCanvas2D = !!testCanvas.getContext && !!testCanvas.getContext('2d');
    } catch {
      hasCanvas2D = false;
    }

    this.cy = cytoscape({
      container: hasCanvas2D ? container : undefined,
      headless: !hasCanvas2D,
      boxSelectionEnabled: false,
      autounselectify: false,
      style: [
        // SEGMENT: Compound container
        {
          selector: 'node[kind = "SEGMENT"]',
          style: {
            'label': 'data(label)',
            'font-family': 'ui-sans-serif, system-ui, sans-serif',
            'font-size': '13px',
            'font-weight': 'bold',
            'text-valign': 'top',
            'text-halign': 'center',
            'text-margin-y': -8,
            'color': this.darkMode() ? '#a7b7ca' : '#334155',
            'background-color': this.darkMode() ? '#192a3d' : '#f8fafc',
            'border-color': this.darkMode() ? '#415a73' : '#cbd5e1',
            'border-width': 2,
            'border-style': 'dashed',
            'shape': 'round-rectangle',
            'padding': '24px',
          },
        },
        // ASSET: Equipment / Target server
        {
          selector: 'node[kind = "ASSET"]',
          style: {
            'label': 'data(label)',
            'font-family': 'ui-sans-serif, system-ui, sans-serif',
            'font-size': '11px',
            'font-weight': 'normal',
            'text-valign': 'bottom',
            'text-halign': 'center',
            'text-margin-y': 4,
            'color': this.darkMode() ? '#eaf1f8' : '#1e293b',
            'background-color': this.darkMode() ? '#3b839b' : '#6366f1',
            'border-color': this.darkMode() ? '#67ddeb' : '#4338ca',
            'border-width': 2,
            'shape': 'round-rectangle',
            'width': 36,
            'height': 36,
          },
        },
        // ESP32: Physical nodes
        {
          selector: 'node[kind = "ESP32"]',
          style: {
            'label': 'data(label)',
            'font-family': 'ui-monospace, monospace',
            'font-size': '11px',
            'text-valign': 'bottom',
            'text-halign': 'center',
            'text-margin-y': 4,
            'color': this.darkMode() ? '#eaf1f8' : '#0f172a',
            'shape': 'ellipse',
            'width': 34,
            'height': 34,
            'border-width': 2,
          },
        },
        // ESP32 Status Variants
        {
          selector: 'node[kind = "ESP32"][status = "ACTIVE"]',
          style: {
            'background-color': '#10b981',
            'border-color': this.darkMode() ? '#67ddeb' : '#059669',
          },
        },
        {
          selector: 'node[kind = "ESP32"][status = "EXECUTING"]',
          style: {
            'background-color': '#3b82f6',
            'border-color': '#1d4ed8',
            'border-width': 4,
          },
        },
        {
          selector: 'node[kind = "ESP32"][status = "INACTIVE"]',
          style: {
            'background-color': '#94a3b8',
            'border-color': this.darkMode() ? '#a7b7ca' : '#64748b',
          },
        },
        {
          selector: 'node[kind = "ESP32"][status = "ERROR"]',
          style: {
            'background-color': '#ef4444',
            'border-color': '#b91c1c',
          },
        },
        // Edges
        {
          selector: 'edge',
          style: {
            'width': 2,
            'line-color': '#94a3b8',
            'target-arrow-color': '#94a3b8',
            'target-arrow-shape': 'triangle',
            'curve-style': 'bezier',
            'label': 'data(relation)',
            'font-size': '9px',
            'text-background-opacity': 0.8,
            'text-background-color': this.darkMode() ? '#192a3d' : '#ffffff',
            'text-background-padding': '2px',
            'color': this.darkMode() ? '#a7b7ca' : '#64748b',
          },
        },
        // Selection State
        {
          selector: ':selected',
          style: {
            'border-color': this.darkMode() ? '#67ddeb' : '#2563eb',
            'border-width': 4,
          },
        },
        // Audit Path Highlight Classes
        {
          selector: '.highlight-origin',
          style: {
            'border-color': this.darkMode() ? '#67ddeb' : '#059669',
            'border-width': 4,
            'border-style': 'solid',
          },
        },
        {
          selector: '.highlight-target',
          style: {
            'border-color': this.darkMode() ? '#67ddeb' : '#4f46e5',
            'border-width': 4,
            'border-style': 'solid',
          },
        },
        {
          selector: '.highlight-path-edge',
          style: {
            'width': 4,
            'line-color': this.darkMode() ? '#67ddeb' : '#f59e0b',
            'target-arrow-color': this.darkMode() ? '#67ddeb' : '#f59e0b',
          },
        },
      ],
      layout: {
        name: 'cose',
        animate: false,
        componentSpacing: 60,
        nodeOverlap: 20,
      },
    });

    this.cy.on('tap', 'node, edge', (evt) => {
      const id = evt.target.id();
      this.elementSelected.emit(id);
    });

    this.cy.on('tap', (evt) => {
      if (evt.target === this.cy) {
        this.elementSelected.emit(null);
      }
    });
  }

  private resolveParentSegmentId(
    node: TopologyNode,
    segments: TopologyNode[]
  ): string | undefined {
    if (node.kind === 'SEGMENT') return undefined;
    const rawSegment = node.segmentId ?? node.logicalSegment ?? null;
    if (!rawSegment) return undefined;

    const matched = segments.find(
      (s) =>
        s.id === rawSegment ||
        s.resourceId === rawSegment ||
        `SEGMENT:${s.resourceId}` === rawSegment ||
        s.label === rawSegment
    );
    if (matched) return matched.id;
    return rawSegment.startsWith('SEGMENT:') ? rawSegment : undefined;
  }

  private computeStructureKey(nodes: TopologyNode[], edges: TopologyEdge[]): string {
    const segments = nodes.filter((n) => n.kind === 'SEGMENT');
    const nodePart = nodes
      .map((n) => `${n.id}|${n.kind}|${this.resolveParentSegmentId(n, segments) ?? ''}`)
      .join(';');
    const edgePart = edges
      .map((e) => `${e.id}|${e.source}|${e.target}|${e.relation}`)
      .join(';');
    return `${nodePart}::${edgePart}`;
  }

  private syncGraphData(nodes: TopologyNode[], edges: TopologyEdge[]): void {
    if (!this.cy) return;

    if (!nodes || nodes.length === 0) {
      this.cy.elements().remove();
      this.renderedStructureKey = null;
      return;
    }

    const nextKey = this.computeStructureKey(nodes, edges);

    // If topology structure is unchanged, update node data (e.g. status, label) in-place
    // using getElementById so WebSocket updates reflect immediately without resetting layout.
    if (this.renderedStructureKey === nextKey && this.cy.nodes().length === nodes.length) {
      this.cy.batch(() => {
        for (const n of nodes) {
          const ele = this.cy?.getElementById(n.id);
          if (ele && ele.length > 0) {
            ele.data({
              label: n.label,
              status: n.status,
              type: n.type,
              ip: n.ip,
              cidr: n.cidr,
              logicalSegment: n.logicalSegment,
            });
          }
        }
      });
      this.applyHighlights(this.auditPath(), this.selectedElementId());
      return;
    }

    this.renderGraph(nodes, edges);
    this.renderedStructureKey = nextKey;
    this.applyHighlights(this.auditPath(), this.selectedElementId());
  }

  private renderGraph(nodes: TopologyNode[], edges: TopologyEdge[]): void {
    if (!this.cy) return;

    const segments = nodes.filter((n) => n.kind === 'SEGMENT');

    this.cy.batch(() => {
      this.cy?.elements().remove();

      // 1. Add compound parents first (SEGMENT nodes)
      const segmentNodes: NodeDefinition[] = segments.map((n) => ({
        group: 'nodes',
        data: {
          id: n.id,
          resourceId: n.resourceId,
          label: n.label,
          kind: n.kind,
          status: n.status,
          type: n.type,
          cidr: n.cidr,
        },
      }));

      // 2. Add children (ESP32 and ASSET nodes) grouped inside their logical segment
      const childNodes: NodeDefinition[] = nodes
        .filter((n) => n.kind !== 'SEGMENT')
        .map((n) => ({
          group: 'nodes',
          data: {
            id: n.id,
            resourceId: n.resourceId,
            label: n.label,
            kind: n.kind,
            status: n.status,
            type: n.type,
            ip: n.ip,
            logicalSegment: n.logicalSegment,
            parent: this.resolveParentSegmentId(n, segments),
          },
        }));

      // 3. Add edges
      const edgeDefs: EdgeDefinition[] = edges.map((e) => ({
        group: 'edges',
        data: {
          id: e.id,
          source: e.source,
          target: e.target,
          relation: e.relation,
        },
      }));

      this.cy?.add([...segmentNodes, ...childNodes, ...edgeDefs]);
    });

    this.cy.resize();

    const containerEl = this.cyContainer()?.nativeElement;
    const w = containerEl && containerEl.clientWidth > 0 ? containerEl.clientWidth : 800;
    const h = containerEl && containerEl.clientHeight > 0 ? containerEl.clientHeight : 600;

    const layout = this.cy.layout({
      name: 'cose',
      animate: false,
      padding: 40,
      boundingBox: { x1: 0, y1: 0, w, h },
      nodeRepulsion: () => 4096,
      idealEdgeLength: () => 64,
      edgeElasticity: () => 32,
      gravity: 0.25,
      numIter: 1000,
    });
    layout.run();

    const hasNaN = this.cy.nodes().some((ele) => {
      const node = ele as unknown as NodeSingular;
      if (node.isParent()) return false;
      const pos = node.position();
      return isNaN(pos.x) || isNaN(pos.y);
    });

    if (hasNaN) {
      this.cy.layout({
        name: 'breadthfirst',
        animate: false,
        padding: 40,
        directed: true,
      }).run();
    }

    this.fitGraph();
  }

  private applyHighlights(path: AuditPath | null, selectedId: string | null): void {
    if (!this.cy) return;

    this.cy.batch(() => {
      // Clear all custom classes
      this.cy?.elements().removeClass('highlight-origin highlight-target highlight-path-edge');

      // Highlight origin node safely using getElementById or resourceId attribute
      if (path?.originNodeId) {
        const byId = this.cy?.getElementById(path.originNodeId);
        const byPrefixedId = this.cy?.getElementById(`ESP32:${path.originNodeId}`);
        if (byId && byId.length > 0) {
          byId.addClass('highlight-origin');
        } else if (byPrefixedId && byPrefixedId.length > 0) {
          byPrefixedId.addClass('highlight-origin');
        } else {
          this.cy?.$(`[resourceId = "${path.originNodeId}"]`).addClass('highlight-origin');
        }
      }

      // Highlight target asset safely using getElementById or resourceId attribute
      if (path?.targetAssetId) {
        const byId = this.cy?.getElementById(path.targetAssetId);
        const byPrefixedId = this.cy?.getElementById(`ASSET:${path.targetAssetId}`);
        if (byId && byId.length > 0) {
          byId.addClass('highlight-target');
        } else if (byPrefixedId && byPrefixedId.length > 0) {
          byPrefixedId.addClass('highlight-target');
        } else {
          this.cy?.$(`[resourceId = "${path.targetAssetId}"]`).addClass('highlight-target');
        }
      }

      // If both origin segment and target segment exist, highlight connecting edge
      if (path?.originSegmentId && path?.targetSegmentId) {
        const originSegId = path.originSegmentId.startsWith('SEGMENT:')
          ? path.originSegmentId
          : `SEGMENT:${path.originSegmentId}`;
        const targetSegId = path.targetSegmentId.startsWith('SEGMENT:')
          ? path.targetSegmentId
          : `SEGMENT:${path.targetSegmentId}`;
        this.cy?.edges().forEach((edge) => {
          const src = edge.data('source');
          const tgt = edge.data('target');
          if (
            (src === originSegId && tgt === targetSegId) ||
            (src === targetSegId && tgt === originSegId)
          ) {
            edge.addClass('highlight-path-edge');
          }
        });
      }

      // Apply selection using getElementById to avoid broken CSS selectors on IDs containing colons (:)
      this.cy?.elements().unselect();
      if (selectedId) {
        this.cy?.getElementById(selectedId).select();
      }
    });
  }

  ngOnDestroy(): void {
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.cy?.destroy();
    this.cy = null;
    this.isInitialized = false;
    this.renderedStructureKey = null;
  }
}
