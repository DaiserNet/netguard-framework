import { describe, it, expect, vi, afterEach } from 'vitest';
import { webcrypto } from 'node:crypto';
import { EDGE_DEMO_FIXTURE } from './edge-fixtures.generated';
import {
  EdgeDemo,
  EdgeDraft,
  EdgeExecution,
  EDGE_VERSION,
  normalizeEdgeNode,
  parseManifest,
  parseExecution,
  availability,
  createEdgeTest,
  mergeExecution,
  validateRegistration,
  verifyPcap,
} from './edge.models';
const fixture = () => JSON.parse(JSON.stringify(EDGE_DEMO_FIXTURE)) as EdgeDemo;
const now = Date.parse('2026-11-16T12:00:00Z');
function setup() {
  const f = fixture();
  return {
    f,
    nodes: f.nodes.map(normalizeEdgeNode),
    manifest: parseManifest(f.manifest),
    draft: {
      auditId: 'audit-test',
      nodeId: 'edge-demo-01',
      targetId: 'lab-web',
      vector: 'TCP_CONNECT',
      ports: '80',
      durationMs: 5000,
      access: 'ALLOWED',
      dnsServer: '192.168.10.20',
      query: 'test.lab.invalid',
      rcode: 'NXDOMAIN',
      answers: '',
      hostname: 'test.lab.invalid',
      certificateVerified: false,
      minTlsVersion: 'TLSv1.2',
    } as EdgeDraft,
  };
}
describe('NG-Edge client contracts', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('keeps legacy ESP32 compatible without inventing capabilities', () => {
    const n = normalizeEdgeNode({
      node_id: 'esp32-01',
      firmware_version: '1',
      ip: '192.168.1.2',
      logical_segment: 'LAB',
      status: 'ACTIVE',
    });
    expect(n.nodeId).toBe('esp32-01');
    expect(n.deviceType).toBe('ESP32');
    expect(n.capabilities).toEqual([]);
  });
  it('does not infer Orange Pi or capabilities from an unknown device type', () => {
    expect(
      normalizeEdgeNode({ deviceType: 'UNKNOWN_HW', capabilities: ['TCP_CONNECT'] }).capabilities,
    ).toEqual([]);
  });
  it('rejects a missing capability manifest or incompatible version', () => {
    expect(() => parseManifest({})).toThrow();
    expect(() => parseManifest({ ...fixture().manifest, contractVersion: '2.0.0' })).toThrow();
  });
  it('uses the 15 second threshold, without changing persisted state', () => {
    const { nodes } = setup();
    expect(availability(nodes[0], now + 15000)).toBe('ACTIVE');
    expect(availability(nodes[0], now + 15001)).toBe('SIN SEÑAL RECIENTE');
    expect(nodes[0].status).toBe('ACTIVE');
  });
  it('rejects inactive, stale or unknown-capability dispatches', () => {
    const { nodes, manifest, draft } = setup();
    expect(() => createEdgeTest(draft, nodes, manifest, now + 16000)).toThrow();
    draft.nodeId = 'edge-offline-02';
    expect(() => createEdgeTest(draft, nodes, manifest, now)).toThrow();
    draft.nodeId = 'esp32-legacy';
    expect(() => createEdgeTest(draft, nodes, manifest, now)).toThrow();
  });
  it('enforces target, vector, segment, ports and duration policies', () => {
    const { nodes, manifest, draft } = setup();
    for (const patch of [
      { ports: '22' },
      { ports: '80,80' },
      { ports: '65536' },
      { ports: '80,,443' },
      { durationMs: 30001 },
      { targetId: 'unknown' },
      { ports: '80,443' },
    ])
      expect(() => createEdgeTest({ ...draft, ...patch }, nodes, manifest, now)).toThrow();
    expect(() =>
      createEdgeTest(draft, nodes, { ...manifest, authorizedSegments: [] }, now),
    ).toThrow();
  });
  it('emits the proposed case DTO with the existing sourceNodeId and explicit parameters', () => {
    const { nodes, manifest, draft } = setup();
    const result = createEdgeTest(draft, nodes, manifest, now);
    expect(result.sourceNodeId).toBe('edge-demo-01');
    expect(result.contractVersion).toBe(EDGE_VERSION);
    expect(result.parameters.ports).toEqual([80]);
    expect(result.expectation).toEqual({ access: 'ALLOWED' });
  });
  it('requires authorized DNS server and preserves expected NXDOMAIN', () => {
    const { nodes, manifest, draft } = setup();
    draft.vector = 'DNS_CHECK';
    draft.ports = '53';
    const result = createEdgeTest(draft, nodes, manifest, now);
    expect(result.expectation).toEqual({ rcode: 'NXDOMAIN', answers: [] });
    expect(() =>
      createEdgeTest({ ...draft, dnsServer: '8.8.8.8' }, nodes, manifest, now),
    ).toThrow();
  });
  it('does not convert an intentionally unverified certificate into a client FAIL', () => {
    const { nodes, manifest, draft } = setup();
    draft.vector = 'TLS_CHECK';
    draft.ports = '443';
    expect(createEdgeTest(draft, nodes, manifest, now).expectation['certificateVerified']).toBe(
      false,
    );
    const e = parseExecution(fixture().scenarios.find((s) => s.key === 'tls')!.execution);
    expect(e.verdict).toBe('PASS');
  });
  it('retains per-port recon details and inconclusive timeout diagnostics', () => {
    const f = fixture();
    const e = parseExecution(f.scenarios.find((s) => s.key === 'recon')!.execution);
    expect(e.observations.map((o) => o.diagnostic)).toEqual(['CONNECTED', 'RST', 'TIMEOUT']);
    const timeout = parseExecution(f.scenarios.find((s) => s.key === 'timeout')!.execution);
    expect(timeout.verdict).toBe('ERROR');
    expect(timeout.observations[0].firewallCorroborated).toBe(false);
  });
  it('ignores duplicate, regressing, cross-correlated and post-terminal events', () => {
    const e = parseExecution(fixture().scenarios[0].execution);
    const sent = { ...e, status: 'SENT', sequence: 1, verdict: null } as EdgeExecution;
    let rows = mergeExecution([], sent);
    expect(mergeExecution(rows, { ...sent })).toBe(rows);
    expect(mergeExecution(rows, { ...sent, nodeId: 'other', sequence: 2 })).toBe(rows);
    rows = mergeExecution(rows, e);
    expect(rows.length).toBe(1);
    expect(mergeExecution(rows, { ...sent, sequence: 10 })).toBe(rows);
  });
  it('validates every shared result and rejects evidence correlation mismatches', () => {
    for (const s of fixture().scenarios) expect(parseExecution(s.execution)).toBe(s.execution);
    const bad = fixture().scenarios.find((s) => s.key === 'pcap')!.execution;
    bad.evidence[0].nodeId = 'other';
    expect(() => parseExecution(bad)).toThrow();
  });
  it('validates registration and refuses unauthorized segments', () => {
    const { manifest } = setup();
    const request = {
      contractVersion: EDGE_VERSION,
      nodeId: 'edge-1',
      deviceType: 'ORANGE_PI' as const,
      agentVersion: '1',
      firmwareVersion: '1',
      ipAddress: '192.168.10.10',
      logicalSegment: 'LAB',
      capabilities: ['TCP_CONNECT' as const],
    };
    expect(() => validateRegistration(request, manifest)).not.toThrow();
    expect(() => validateRegistration({ ...request, logicalSegment: 'WAN' }, manifest)).toThrow();
    expect(() =>
      validateRegistration({ ...request, capabilities: ['TCP_CONNECT', 'TCP_CONNECT'] }, manifest),
    ).toThrow();
  });
  it('checks PCAP magic, size, readiness and SHA-256 before saving', async () => {
    vi.stubGlobal('crypto', webcrypto);
    const bytes = new Uint8Array([
      212, 195, 178, 161, 2, 0, 4, 0, 0, 0, 0, 0, 0, 0, 0, 0, 255, 255, 0, 0, 1, 0, 0, 0,
    ]);
    const p = fixture().scenarios.find((s) => s.key === 'pcap')!.execution.evidence[0];
    await expect(verifyPcap(bytes, p, 10485760)).resolves.toBeUndefined();
    const altered = bytes.slice();
    altered[10] = 1;
    await expect(verifyPcap(altered, p, 10485760)).rejects.toThrow('SHA');
    await expect(verifyPcap(bytes, { ...p, status: 'PENDING' }, 10485760)).rejects.toThrow();
    await expect(verifyPcap(bytes, p, 23)).rejects.toThrow();
  });
  it('accepts later evidence enrichment without changing a terminal verdict', () => {
    const done = parseExecution(fixture().scenarios.find((s) => s.key === 'pcap')!.execution);
    const pending = structuredClone(done);
    pending.evidence[0].status = 'PENDING';
    const next = { ...done, sequence: done.sequence + 1 };
    const rows = mergeExecution([pending], next);
    expect(rows[0].evidence[0].status).toBe('VERIFIED');
    expect(mergeExecution(rows, { ...next, sequence: next.sequence + 1, verdict: 'FAIL' })).toBe(
      rows,
    );
  });
});
