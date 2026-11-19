import { Component, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import {
  EDGE_VERSION,
  EDGE_VECTORS,
  EdgeDraft,
  EdgeRegistration,
  EdgeVector,
  availability,
} from './edge.models';
import { EdgeStore } from './edge.store';
@Component({
  selector: 'app-edge-page',
  standalone: true,
  imports: [CommonModule, FormsModule],
  providers: [EdgeStore],
  templateUrl: './edge-page.component.html',
  styleUrl: './edge-page.component.scss',
})
export class EdgePageComponent {
  readonly store = inject(EdgeStore);
  readonly vectors = EDGE_VECTORS;
  readonly version = EDGE_VERSION;
  readonly availability = availability;
  readonly filter = signal('');
  readonly verdict = signal('ALL');
  readonly type = signal('ALL');
  readonly shownNodes = computed(() =>
    this.store
      .nodes()
      .filter(
        (n) =>
          (this.type() === 'ALL' || n.deviceType === this.type()) &&
          `${n.nodeId} ${n.ipAddress} ${n.logicalSegment}`
            .toLowerCase()
            .includes(this.filter().toLowerCase()),
      ),
  );
  readonly history = computed(() =>
    this.store
      .executions()
      .filter(
        (e) =>
          (this.verdict() === 'ALL' || e.verdict === this.verdict()) &&
          `${e.nodeId} ${e.auditId} ${e.vector} ${e.executionId}`
            .toLowerCase()
            .includes(this.filter().toLowerCase()),
      ),
  );
  draft: EdgeDraft = {
    auditId: 'audit-edge-01',
    nodeId: '',
    targetId: '',
    vector: 'TCP_CONNECT',
    ports: '80',
    durationMs: 5000,
    access: 'ALLOWED',
    dnsServer: '',
    query: 'service.lab.invalid',
    rcode: 'NOERROR',
    answers: '',
    hostname: 'service.lab.invalid',
    certificateVerified: true,
    minTlsVersion: 'TLSv1.2',
  };
  registration: EdgeRegistration = {
    contractVersion: EDGE_VERSION,
    nodeId: '',
    firmwareVersion: '1.0.0',
    ipAddress: '',
    logicalSegment: '',
    deviceType: 'ORANGE_PI',
    agentVersion: '',
    capabilities: [],
  };
  scenarioKey = 'tcp-pass';
  availableVectors() {
    const n = this.store.nodes().find((n) => n.nodeId === this.draft.nodeId);
    return EDGE_VECTORS.filter(
      (v) =>
        n?.capabilities.includes(v) &&
        this.store.manifest()?.vectors.includes(v) &&
        this.store
          .manifest()
          ?.targets.find((t) => t.targetId === this.draft.targetId)
          ?.vectors.includes(v),
    );
  }
  scenarios() {
    return this.store.scenarios().filter((s) => s.execution.vector === this.draft.vector);
  }
  chooseNode() {
    const allowed = this.availableVectors();
    if (!allowed.includes(this.draft.vector) && allowed.length) this.draft.vector = allowed[0];
    this.changeVector();
  }
  chooseTarget() {
    const t = this.store.manifest()?.targets.find((t) => t.targetId === this.draft.targetId);
    if (t) {
      this.draft.dnsServer = t.ipAddress;
      this.draft.ports = String(t.ports[0] ?? 80);
    }
    this.chooseNode();
  }
  changeVector() {
    if (this.store.demo()) {
      const s = this.scenarios()[0];
      if (s) {
        this.scenarioKey = s.key;
        this.useScenario();
      }
    }
  }
  useScenario() {
    const s = this.store.scenarios().find((s) => s.key === this.scenarioKey);
    if (!s) return;
    const e = s.execution;
    this.draft.access = String(e.expectation['access'] ?? 'ALLOWED');
    this.draft.rcode = String(e.expectation['rcode'] ?? 'NOERROR');
    this.draft.answers = ((e.expectation['answers'] as string[]) ?? []).join(',');
    this.draft.certificateVerified = e.expectation['certificateVerified'] !== false;
    this.draft.minTlsVersion = String(e.expectation['minTlsVersion'] ?? 'TLSv1.2');
    this.draft.query = e.dns?.query ?? this.draft.query;
    this.draft.hostname = e.tls?.hostname ?? this.draft.hostname;
    this.draft.ports = e.observations.length
      ? e.observations.map((o) => o.port).join(',')
      : this.draft.vector === 'DNS_CHECK'
        ? '53'
        : this.draft.vector === 'TLS_CHECK'
          ? '443'
          : '80';
  }
  toggleCapability(v: EdgeVector, enabled: boolean) {
    this.registration.capabilities = enabled
      ? [...this.registration.capabilities, v]
      : this.registration.capabilities.filter((x) => x !== v);
  }
  format(value: unknown) {
    return JSON.stringify(value, null, 2);
  }
}
