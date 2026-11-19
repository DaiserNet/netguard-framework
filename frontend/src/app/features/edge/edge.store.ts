import { computed, inject, Injectable, OnDestroy, signal } from '@angular/core';
import { Subscription } from 'rxjs';
import { AuthFacade } from '../../core/auth/facades/auth.facade';
import {
  edgeMockStore,
  isEdgeMockEnabled,
  MOCK_EDGE_MANIFEST,
  MOCK_PCAP_BYTES,
} from '../../core/mocks/edge-mock.data';
import { WebSocketService } from '../../core/realtime/websocket.service';
import { EdgeApiService } from './edge-api.service';
import {
  EDGE_VERSION,
  EdgeDemo,
  EdgeDraft,
  EdgeExecution,
  EdgeManifest,
  EdgeNode,
  EdgeRegistration,
  EdgeScenario,
  EdgeEvidence,
  availability,
  createEdgeTest,
  mergeExecution,
  normalizeEdgeNode,
  parseExecution,
  parseManifest,
  validateRegistration,
  verifyPcap,
} from './edge.models';
@Injectable()
export class EdgeStore implements OnDestroy {
  readonly auth = inject(AuthFacade);
  private api = inject(EdgeApiService);
  private ws = inject(WebSocketService);
  readonly demo = this.auth.isDemo;
  readonly nodes = signal<EdgeNode[]>([]);
  readonly manifest = signal<EdgeManifest | null>(null);
  readonly executions = signal<EdgeExecution[]>([]);
  readonly scenarios = signal<EdgeScenario[]>([]);
  readonly busy = signal(false);
  readonly message = signal('');
  readonly error = signal('');
  readonly now = signal(Date.now());
  readonly heartbeatDemo = signal(true);
  readonly selectedId = signal('');
  readonly ignored = signal(0);
  readonly ready = computed(() => this.manifest() !== null);
  readonly selected = computed(
    () => this.executions().find((x) => x.executionId === this.selectedId()) ?? null,
  );
  private destroyed = false;
  private simulation: ReturnType<typeof setInterval> | null = null;
  private loadingHistory = false;
  private sub: Subscription;
  private tick = setInterval(() => {
    this.now.set(Date.now());
    if (this.demo() && this.heartbeatDemo())
      this.nodes.update((rows) =>
        rows.map((n) =>
          n.status === 'ACTIVE' ? { ...n, lastActivityAt: new Date().toISOString() } : n,
        ),
      );
  }, 1000);
  private poll = setInterval(() => {
    if (!this.demo() && this.ready() && !this.busy() && !document.hidden)
      void this.refreshHistory();
  }, 5000);
  constructor() {
    this.sub = this.ws.onEvent<unknown>('edge.execution.updated').subscribe((value) => {
      if (!this.demo() && this.ready()) this.accept(value);
    });
    void this.load();
  }
  private explain(error: unknown) {
    return error instanceof Error
      ? error.message
      : 'No se pudo contactar al backend Edge. Confirma el contrato y vuelve a intentar.';
  }
  async load() {
    this.busy.set(true);
    this.error.set('');
    try {
      if (this.demo()) {
        const response = await fetch(new URL('edge-demo/demo.json', document.baseURI));
        if (!response.ok) throw Error('No se pudo abrir la demostración.');
        const data = (await response.json()) as EdgeDemo;
        if (this.destroyed) return;
        const demoManifest = parseManifest(data.manifest);
        const demoNodes = data.nodes
          .map(normalizeEdgeNode)
          .map((n) =>
            n.status === 'ACTIVE' ? { ...n, lastActivityAt: new Date().toISOString() } : n,
          );
        if (isEdgeMockEnabled()) {
          this.manifest.set({
            ...demoManifest,
            authorizedSegments: Array.from(
              new Set([
                ...MOCK_EDGE_MANIFEST.authorizedSegments,
                ...demoManifest.authorizedSegments,
              ]),
            ),
            targets: [
              ...MOCK_EDGE_MANIFEST.targets.filter(
                (t) => !demoManifest.targets.some((dt) => dt.targetId === t.targetId),
              ),
              ...demoManifest.targets,
            ],
          });
          const mockNodes = edgeMockStore.getNodes();
          this.nodes.set([
            ...mockNodes,
            ...demoNodes.filter((dn) => !mockNodes.some((mn) => mn.nodeId === dn.nodeId)),
          ]);
          const initialExecs = edgeMockStore.getExecutions();
          this.executions.set(initialExecs);
          if (!this.selectedId() && initialExecs.length) {
            this.selectedId.set(initialExecs[0].executionId);
          }
        } else {
          this.manifest.set(demoManifest);
          this.nodes.set(demoNodes);
        }
        this.scenarios.set(
          data.scenarios.map((s) => ({ ...s, execution: parseExecution(s.execution) })),
        );
        this.message.set(
          'Demostración local: no se envían comandos ni se registran equipos en el servidor.',
        );
      } else {
        const nodes = await this.api.nodes();
        if (!this.destroyed) {
          this.nodes.set(nodes);
          if (isEdgeMockEnabled() && !this.ready()) {
            const manifest = await this.api.probe();
            if (!this.destroyed) {
              this.manifest.set(manifest);
              await this.refreshHistory();
            }
          }
        }
      }
    } catch (error) {
      if (!this.destroyed) this.error.set(this.explain(error));
    } finally {
      if (!this.destroyed) this.busy.set(false);
    }
  }
  async connect() {
    if (this.demo() || this.busy()) return;
    this.busy.set(true);
    this.manifest.set(null);
    this.error.set('');
    try {
      const manifest = await this.api.probe();
      if (this.destroyed) return;
      this.manifest.set(manifest);
      this.message.set('Contrato compatible. El servidor seguirá validando permisos y políticas.');
      await this.refreshHistory();
    } catch (error) {
      if (!this.destroyed) this.error.set(this.explain(error));
    } finally {
      if (!this.destroyed) this.busy.set(false);
    }
  }
  async refreshHistory() {
    if (this.loadingHistory || !this.ready() || this.demo()) return;
    this.loadingHistory = true;
    try {
      const rows = await this.api.history(this.manifest());
      if (this.destroyed) return;
      let next = this.executions();
      for (const row of rows) next = mergeExecution(next, row);
      this.executions.set(next);
      if (!this.selectedId() && next.length) this.selectedId.set(next[0].executionId);
    } catch (error) {
      if (!this.destroyed) this.error.set(this.explain(error));
    } finally {
      this.loadingHistory = false;
    }
  }
  accept(value: unknown) {
    try {
      const next = parseExecution(value);
      this.executions.update((rows) => mergeExecution(rows, next));
      if (!this.selectedId()) this.selectedId.set(next.executionId);
    } catch {
      this.ignored.update((n) => n + 1);
      this.error.set('Se ignoró una actualización incompatible; actualiza el historial.');
    }
  }
  async register(body: EdgeRegistration) {
    if (this.busy()) return;
    this.error.set('');
    try {
      validateRegistration(body, this.manifest() ?? undefined);
      if (!this.demo() && !this.ready())
        throw Error('Registro preparado; comprueba el contrato antes de enviarlo.');
      this.busy.set(true);
      const node = this.demo()
        ? normalizeEdgeNode({ ...body, status: 'ACTIVE', lastActivityAt: new Date().toISOString() })
        : await this.api.register(body, this.manifest());
      if (this.destroyed) return;
      this.nodes.update((rows) => [node, ...rows.filter((n) => n.nodeId !== node.nodeId)]);
      this.message.set(
        this.demo()
          ? 'Inventario de demostración actualizado por nodeId.'
          : 'Registro confirmado por el servidor.',
      );
    } catch (error) {
      if (!this.destroyed) this.error.set(this.explain(error));
    } finally {
      if (!this.destroyed) this.busy.set(false);
    }
  }
  exportRegistration(body: EdgeRegistration) {
    try {
      validateRegistration(body);
      this.saveBytes(
        new TextEncoder().encode(JSON.stringify(body, null, 2)),
        'registro-edge.json',
        'application/json',
      );
    } catch (error) {
      this.error.set(this.explain(error));
    }
  }
  async dispatch(draft: EdgeDraft, scenarioKey: string) {
    if (this.busy()) return;
    this.error.set('');
    try {
      const manifest = this.manifest();
      if (!manifest) throw Error('Comprueba la compatibilidad antes de preparar una ejecución.');
      const body = createEdgeTest(draft, this.nodes(), manifest, this.now());
      this.busy.set(true);
      if (this.demo()) {
        const template = this.scenarios().find(
          (s) => s.key === scenarioKey && s.execution.vector === draft.vector,
        );
        if (!template) throw Error('Selecciona un escenario del vector elegido.');
        if (JSON.stringify(body.expectation) !== JSON.stringify(template.execution.expectation))
          throw Error('El escenario tiene una expectativa fija; vuelve a seleccionarlo.');
        const id = Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
        const base = {
          ...structuredClone(template.execution),
          executionId: 'demo-exec-' + id,
          commandId: 'demo-command-' + id,
          testId: 'demo-test-' + id,
          auditId: draft.auditId,
          nodeId: draft.nodeId,
          expectation: body.expectation,
        };
        base.evidence = base.evidence.map((e) => ({
          ...e,
          executionId: base.executionId,
          nodeId: base.nodeId,
        }));
        const states = ['SENT', 'RECEIVED', 'RUNNING', template.execution.status] as const;
        let step = 0;
        this.selectedId.set(base.executionId);
        const advance = () => {
          const status = states[step];
          const terminal = step === 3;
          this.accept({
            ...base,
            status,
            sequence: step + 1,
            occurredAt: new Date().toISOString(),
            verdict: terminal ? base.verdict : null,
            observations: terminal ? base.observations : [],
            dns: terminal ? base.dns : undefined,
            tls: terminal ? base.tls : undefined,
            technicalError: terminal ? base.technicalError : undefined,
            evidence: terminal ? base.evidence : [],
          });
          step++;
          if (step === 4) {
            if (this.simulation) clearInterval(this.simulation);
            this.simulation = null;
            this.busy.set(false);
            this.message.set(
              'Simulación completada. La evaluación mostrada pertenece al escenario de ejemplo.',
            );
          }
        };
        this.message.set('Simulación en progreso; esperando los siguientes estados del escenario.');
        advance();
        this.simulation = setInterval(advance, 700);
      } else {
        const execution = await this.api.dispatch(body, manifest);
        if (this.destroyed) return;
        if (
          execution.nodeId !== draft.nodeId ||
          execution.auditId !== draft.auditId ||
          execution.vector !== draft.vector
        )
          throw Error('La correlación del despacho no coincide con la solicitud.');
        this.accept(execution);
        this.selectedId.set(execution.executionId);
        this.message.set('Orden confirmada por el servidor. Esperando actualizaciones.');
        this.busy.set(false);
      }
    } catch (error) {
      if (!this.destroyed) {
        this.error.set(this.explain(error));
        this.busy.set(false);
      }
    }
  }
  async download(e: EdgeEvidence) {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    try {
      const manifest = this.manifest();
      if (!manifest) throw Error('Contrato no disponible.');
      let bytes: Uint8Array;
      if (isEdgeMockEnabled()) {
        bytes = new Uint8Array(MOCK_PCAP_BYTES);
      } else if (this.demo()) {
        const response = await fetch(new URL('edge-demo/example-empty.pcap', document.baseURI));
        bytes = new Uint8Array(await response.arrayBuffer());
      } else bytes = await this.api.pcap(e, manifest);
      await verifyPcap(bytes, e, manifest.maxEvidenceBytes);
      if (this.destroyed) return;
      this.saveBytes(
        bytes,
        `${this.demo() ? 'EJEMPLO-vacio-' : ''}${e.evidenceId}.pcap`,
        'application/vnd.tcpdump.pcap',
      );
      this.message.set('SHA-256 comprobado antes de guardar el archivo.');
    } catch (error) {
      if (!this.destroyed) this.error.set(this.explain(error));
    } finally {
      if (!this.destroyed) this.busy.set(false);
    }
  }
  private saveBytes(bytes: Uint8Array, name: string, type: string) {
    const blob = new Blob([new Uint8Array(bytes).buffer], { type });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  ngOnDestroy() {
    this.destroyed = true;
    this.sub.unsubscribe();
    clearInterval(this.tick);
    clearInterval(this.poll);
    if (this.simulation) clearInterval(this.simulation);
  }
}
