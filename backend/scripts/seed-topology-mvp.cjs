// Declarative demo only: creates topology through HTTP; does not run audits.
require('dotenv').config({ quiet: true });

const base = (process.argv[2] || `http://127.0.0.1:${process.env.PORT || 3000}/api/v1`).replace(/\/$/, '');
async function request(path, body) {
  const response = await fetch(base + path, {
    method: body ? 'POST' : 'GET',
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error(`${path}: HTTP ${response.status} ${await response.text()}`);
  return response.json();
}

async function main() {
  let topology = await request('/topology');
  const probes = ['esp32-lab-01', 'esp32-test-001'];
  for (const id of probes) {
    const node = topology.nodes.find(n => n.kind === 'ESP32' && n.resourceId === id);
    if (!node || node.logicalSegment !== 'laboratorio-b') {
      throw new Error(`Expected existing ESP32 ${id} in laboratorio-b; no registration will be changed.`);
    }
  }
  const segments = [
    { id: 'laboratorio-b', name: 'Laboratorio B - sondas ESP32', cidr: '192.168.10.0/24', type: 'LAB' },
    { id: 'mvp-demo-servicios', name: 'DEMO - servicios auditables', cidr: '192.0.2.0/24', type: 'DMZ' },
    { id: 'mvp-demo-gestion', name: 'DEMO - gestion NetGuard', cidr: '198.51.100.0/24', type: 'MANAGEMENT' },
  ];
  const assets = [
    { id: 'mvp-demo-web', name: 'DEMO - servidor web HTTP', type: 'WEB_SERVER', ip: '192.0.2.10', segmentId: 'mvp-demo-servicios' },
    { id: 'mvp-demo-dns', name: 'DEMO - servidor DNS', type: 'DNS_SERVER', ip: '192.0.2.53', segmentId: 'mvp-demo-servicios' },
    { id: 'mvp-demo-ssh', name: 'DEMO - servidor SSH', type: 'SSH_SERVER', ip: '192.0.2.22', segmentId: 'mvp-demo-servicios' },
    { id: 'mvp-demo-backend', name: 'DEMO - Backend NetGuard API y evidencias', type: 'BACKEND', ip: '198.51.100.10', segmentId: 'mvp-demo-gestion' },
  ];
  const endpoint = (kind, id) => ({ kind, id });
  const edges = [
    { source: endpoint('SEGMENT', 'laboratorio-b'), target: endpoint('SEGMENT', 'mvp-demo-servicios'), relation: 'DEMO_ROUTES_TO' },
    { source: endpoint('SEGMENT', 'laboratorio-b'), target: endpoint('SEGMENT', 'mvp-demo-gestion'), relation: 'DEMO_ROUTES_TO' },
    { source: endpoint('ESP32', probes[0]), target: endpoint('ASSET', 'mvp-demo-web'), relation: 'AUDITS' },
    { source: endpoint('ESP32', probes[0]), target: endpoint('ASSET', 'mvp-demo-dns'), relation: 'AUDITS' },
    { source: endpoint('ESP32', probes[1]), target: endpoint('ASSET', 'mvp-demo-web'), relation: 'AUDITS' },
    { source: endpoint('ESP32', probes[1]), target: endpoint('ASSET', 'mvp-demo-ssh'), relation: 'AUDITS' },
    ...probes.map(id => ({ source: endpoint('ESP32', id), target: endpoint('ASSET', 'mvp-demo-backend'), relation: 'REPORTS_TO' })),
  ];
  // Check all pre-existing resource IDs before writing, and preserve their configuration.
  for (const [kind, values] of [['SEGMENT', segments], ['ASSET', assets]]) {
    for (const value of values) {
      const existing = topology.nodes.find(n => n.id === `${kind}:${value.id}`);
      if (!existing) continue;
      const expected = { label: value.name, type: value.type,
        ...(kind === 'SEGMENT' ? { cidr: value.cidr } : { ip: value.ip, segmentId: `SEGMENT:${value.segmentId}` }) };
      if (Object.entries(expected).some(([key, v]) => existing[key] !== v)) {
        throw new Error(`Existing ${kind}:${value.id} differs from demo; review configuration before continuing.`);
      }
    }
  }
  for (const [kind, path, values] of [['SEGMENT', 'segments', segments], ['ASSET', 'assets', assets]]) {
    for (const value of values) {
      if (topology.nodes.some(n => n.id === `${kind}:${value.id}`)) continue;
      await request(`/topology/${path}`, value);
      console.log(`Created ${kind}:${value.id}`);
    }
  }
  for (const edge of edges) {
    const source = `${edge.source.kind}:${edge.source.id}`;
    const target = `${edge.target.kind}:${edge.target.id}`;
    if (topology.edges.some(e => e.source === source && e.target === target && e.relation === edge.relation)) continue;
    await request('/topology/edges', edge);
    console.log(`Created ${source} -> ${target} (${edge.relation})`);
  }
  topology = await request('/topology');
  const expectedIds = [...segments.map(s => `SEGMENT:${s.id}`), ...assets.map(a => `ASSET:${a.id}`), ...probes.map(id => `ESP32:${id}`)];
  if (expectedIds.some(id => !topology.nodes.some(n => n.id === id)) ||
      edges.some(e => !topology.edges.some(actual => actual.source === `${e.source.kind}:${e.source.id}` && actual.target === `${e.target.kind}:${e.target.id}` && actual.relation === e.relation)) ||
      probes.some(id => !topology.nodes.some(n => n.id === `ESP32:${id}` && n.segmentId === 'SEGMENT:laboratorio-b'))) {
    throw new Error('Final topology verification failed');
  }
  console.log(JSON.stringify({ endpoint: base + '/topology', nodes: topology.nodes.length, edges: topology.edges.length,
    probes: topology.nodes.filter(n => n.kind === 'ESP32').map(n => ({ id: n.resourceId, segmentId: n.segmentId, status: n.status })) }, null, 2));
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
