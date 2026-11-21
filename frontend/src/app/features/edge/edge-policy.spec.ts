import { describe, expect, it } from 'vitest';
import { Esp32Node } from '../nodes/models/node.model';
import { buildEdgeCommand, EdgeDraft, supportsVector } from './edge-policy';
const node: Esp32Node = {
  nodeId: 'edge-01',
  nodeType: 'ORANGE_PI',
  capabilities: [
    'TCP_CONNECT',
    'TCP_PORT_CHECK',
    'LIMITED_RECON',
    'DNS_CHECK',
    'TLS_CHECK',
    'PCAP',
  ],
  firmwareVersion: '2.0',
  ip: '10.0.0.2',
  logicalSegment: 'LAB',
  status: 'ACTIVE',
  lastActivityAt: '',
  errorReason: null,
  registeredAt: '',
};
const draft: EdgeDraft = {
  auditId: 'a',
  nodeId: node.nodeId,
  targetId: 'dns-lab',
  vector: 'DNS_CHECK',
  expectedResult: 'ALLOWED',
  port: 53,
  ports: '22,80,443',
  timeoutMs: 3000,
  domain: 'netguard.lab',
  recordType: 'A',
  tlsHostname: 'netguard.lab',
  verifyCertificate: true,
  durationSeconds: 10,
  maxPackets: 100,
  pcapFilter: 'tcp',
  interface: 'eth0',
  snaplen: 65535,
};
describe('Contratos de despacho Edge', () => {
  it('envía solamente los parámetros DNS del DTO real, conservando el vector', () => {
    expect(buildEdgeCommand(draft, node)).toEqual({
      nodeId: 'edge-01',
      vector: 'DNS_CHECK',
      timeoutMs: 3000,
      domain: 'netguard.lab',
      recordType: 'A',
    });
  });
  it('no permite DNS ni TCP_PORT_CHECK en ESP32 incluso con capacidades declaradas', () => {
    expect(supportsVector({ ...node, nodeType: 'ESP32' }, 'DNS_CHECK')).toBe(false);
    expect(supportsVector({ ...node, nodeType: 'ESP32' }, 'TCP_PORT_CHECK')).toBe(false);
  });
  it('acepta CONNECTIVITY como alias de TCP_CONNECT', () => {
    expect(
      supportsVector({ ...node, nodeType: 'ESP32', capabilities: ['CONNECTIVITY'] }, 'TCP_CONNECT'),
    ).toBe(true);
  });
  it('rechaza sondas inactivas y sin capacidad', () => {
    expect(() => buildEdgeCommand(draft, { ...node, status: 'INACTIVE' })).toThrow('activa');
    expect(() => buildEdgeCommand(draft, { ...node, capabilities: [] })).toThrow('capacidad');
  });
  it('valida límites de puertos, tiempo y captura', () => {
    expect(() =>
      buildEdgeCommand(
        { ...draft, vector: 'LIMITED_RECON', ports: Array(65).fill('80').join(',') },
        node,
      ),
    ).toThrow('64');
    expect(() => buildEdgeCommand({ ...draft, vector: 'TCP_CONNECT', port: 0 }, node)).toThrow(
      'Puerto',
    );
    expect(() => buildEdgeCommand({ ...draft, timeoutMs: 15001 }, node)).toThrow('Tiempo');
    expect(() => buildEdgeCommand({ ...draft, vector: 'PCAP', durationSeconds: 61 }, node)).toThrow(
      'Duración',
    );
    expect(() => buildEdgeCommand({ ...draft, vector: 'PCAP', maxPackets: 1001 }, node)).toThrow(
      'Paquetes',
    );
  });
  it('envía los nombres PCAP admitidos y excluye campos de otros vectores', () => {
    expect(buildEdgeCommand({ ...draft, vector: 'PCAP' }, node)).toEqual({
      nodeId: 'edge-01',
      vector: 'PCAP',
      timeoutMs: 3000,
      durationSeconds: 10,
      maxPackets: 100,
      pcapFilter: 'tcp',
      interface: 'eth0',
      snaplen: 65535,
    });
  });
});
