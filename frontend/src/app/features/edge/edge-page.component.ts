import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { IconComponent } from '../../shared/components/icon/icon.component';
import { DatePipe, JsonPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { EMPTY, catchError, exhaustMap, firstValueFrom, forkJoin, timer } from 'rxjs';
import { apiError } from '../../core/api/api-error';
import { NodesApiService } from '../nodes/data-access/nodes-api.service';
import { Esp32Node } from '../nodes/models/node.model';
import { TopologyApiService } from '../topology/data-access/topology-api.service';
import { TopologyNode } from '../topology/models/topology.model';
import { AuthFacade } from '../../core/auth/facades/auth.facade';
import { EdgeApiService, EdgeExecution, PcapEvidence, validatePcap } from './edge-api.service';
import {
  buildEdgeCommand,
  EdgeDraft,
  EDGE_VECTORS,
  supportsVector,
  VECTOR_RULES,
} from './edge-policy';
@Component({
  selector: 'app-edge-page',
  standalone: true,
  imports: [FormsModule, JsonPipe, DatePipe, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './edge-page.component.html',
  styleUrl: './edge-page.component.scss',
})
export class EdgePageComponent {
  private readonly api = inject(EdgeApiService);
  private readonly nodesApi = inject(NodesApiService);
  private readonly topology = inject(TopologyApiService);
  private readonly auth = inject(AuthFacade);
  private readonly destroyRef = inject(DestroyRef);
  readonly vectors = EDGE_VECTORS;
  readonly nodes = signal<Esp32Node[]>([]);
  readonly targets = signal<TopologyNode[]>([]);
  readonly history = signal<EdgeExecution[]>([]);
  readonly execution = signal<EdgeExecution | null>(null);
  readonly loading = signal(false);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly trackingError = signal('');
  readonly notice = signal('');
  readonly downloading = signal<string | null>(null);
  readonly demo = this.auth.isDemo;
  private selectedExecution = '';
  private readVersion = 0;
  private savedCase: { id: string; fingerprint: string } | null = null;
  draft: EdgeDraft = {
    auditId: 'audit-' + new Date().toISOString().slice(0, 10),
    nodeId: '',
    targetId: '',
    vector: 'TCP_CONNECT',
    expectedResult: 'BLOCKED',
    port: 80,
    ports: '22,80,443',
    timeoutMs: 5000,
    domain: '',
    recordType: 'A',
    tlsHostname: '',
    verifyCertificate: true,
    durationSeconds: 10,
    maxPackets: 100,
    pcapFilter: '',
    interface: '',
    snaplen: 65535,
  };
  registration: {
    nodeId: string;
    nodeType: 'ESP32' | 'ORANGE_PI';
    firmwareVersion: string;
    ipAddress: string;
    logicalSegment: string;
  } = { nodeId: '', nodeType: 'ORANGE_PI', firmwareVersion: '', ipAddress: '', logicalSegment: '' };
  constructor() {
    void this.refresh();
    timer(5000, 5000)
      .pipe(
        takeUntilDestroyed(),
        exhaustMap(() => {
          const id = this.selectedExecution;
          const version = this.readVersion;
          if (!id || this.demo()) return EMPTY;
          return this.api.execution(id).pipe(
            catchError((e) => {
              this.trackingError.set(apiError(e));
              return EMPTY;
            }),
            // A late response for an earlier selection must not replace the current execution.
            exhaustMap((value) => {
              if (version === this.readVersion) {
                this.execution.set(value);
                this.trackingError.set('');
              }
              return EMPTY;
            }),
          );
        }),
      )
      .subscribe();
  }
  compatible(node: Esp32Node): boolean {
    return supportsVector(node, this.draft.vector);
  }
  vectorChanged(): void {
    const rule = VECTOR_RULES[this.draft.vector];
    this.draft.port = rule.port;
    this.draft.timeoutMs =
      this.draft.vector === 'DNS_CHECK'
        ? 3000
        : this.draft.vector === 'LIMITED_RECON'
          ? 15000
          : this.draft.vector === 'TLS_CHECK'
            ? 8000
            : this.draft.vector === 'PCAP'
              ? 10000
              : 5000;
  }
  async refresh(): Promise<void> {
    if (this.demo() || this.loading()) return;
    this.loading.set(true);
    this.error.set('');
    try {
      const result = await firstValueFrom(
        forkJoin({
          nodes: this.nodesApi.getNodes(),
          topology: this.topology.getTopology(),
          history: this.api.history(),
        }),
      );
      if (this.destroyRef.destroyed) return;
      this.nodes.set(result.nodes);
      this.targets.set(result.topology.nodes.filter((n) => n.kind === 'ASSET'));
      this.history.set(result.history);
    } catch (e) {
      this.error.set(apiError(e));
    } finally {
      this.loading.set(false);
    }
  }
  async run(): Promise<void> {
    if (this.busy() || this.demo()) return;
    this.busy.set(true);
    this.error.set('');
    this.notice.set('');
    try {
      const draft = { ...this.draft };
      if (!this.targets().some((t) => t.resourceId === draft.targetId))
        throw new Error('Selecciona un activo registrado en el servidor.');
      const node = await firstValueFrom(this.nodesApi.getNodeById(draft.nodeId));
      const command = buildEdgeCommand(draft, node);
      const fingerprint = JSON.stringify(draft);
      if (this.savedCase?.fingerprint !== fingerprint) {
        const testCase = await firstValueFrom(
          this.api.create({
            auditId: draft.auditId.trim(),
            sourceNodeId: draft.nodeId,
            targetId: draft.targetId,
            vector: draft.vector,
            protocol: VECTOR_RULES[draft.vector].protocol,
            port: command.port ?? VECTOR_RULES[draft.vector].port,
            expectedResult: draft.expectedResult,
          }),
        );
        this.savedCase = { id: testCase.id, fingerprint };
      }
      const result = await firstValueFrom(this.api.execute(this.savedCase!.id, command));
      this.notice.set(
        `Orden enviada. Caso: ${result.testCaseId}. Ejecución: ${result.executionId}. La evaluación depende de la respuesta de la sonda.`,
      );
      await this.inspect(result.executionId);
      void this.refresh();
    } catch (e) {
      this.error.set(
        apiError(e) +
          (this.savedCase
            ? ` Caso conservado: ${this.savedCase.id}; reintentar reutiliza el caso si no cambias los datos.`
            : ''),
      );
    } finally {
      this.busy.set(false);
    }
  }
  async inspect(id: string): Promise<void> {
    this.selectedExecution = id;
    const version = ++this.readVersion;
    this.execution.set(null);
    this.trackingError.set('');
    try {
      const value = await firstValueFrom(this.api.execution(id));
      if (version === this.readVersion && !this.destroyRef.destroyed) this.execution.set(value);
    } catch (e) {
      if (version === this.readVersion) this.trackingError.set(apiError(e));
    }
  }
  async register(): Promise<void> {
    if (this.busy() || this.demo()) return;
    this.busy.set(true);
    this.error.set('');
    this.notice.set('');
    try {
      await firstValueFrom(this.api.register({ ...this.registration }));
      this.notice.set(
        'Sonda registrada o actualizada. Su disponibilidad depende de los heartbeats recibidos por el servidor.',
      );
      await this.refresh();
    } catch (e) {
      this.error.set(apiError(e));
    } finally {
      this.busy.set(false);
    }
  }
  async download(evidence: PcapEvidence): Promise<void> {
    if (this.downloading()) return;
    this.downloading.set(evidence.id);
    this.error.set('');
    try {
      const blob = await firstValueFrom(this.api.download(evidence.id));
      await validatePcap(blob, evidence);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = evidence.fileName.replace(/[^a-zA-Z0-9._-]/g, '_') || 'captura.pcap';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      this.notice.set('Captura descargada después de verificar tamaño, cabecera y SHA-256.');
    } catch (e) {
      this.error.set(apiError(e));
    } finally {
      this.downloading.set(null);
    }
  }
}
