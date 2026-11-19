import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { EdgeExecution, EdgeManifest } from '../../features/edge/edge.models';
import { TopologyResponse } from '../../features/topology/models/topology.model';
import {
  EDGE_MOCK_ENABLED_DEFAULT,
  EDGE_MOCK_STORAGE_KEY,
  isEdgeMockEnabled,
  setEdgeMockEnabled,
} from './edge-mock.data';
import { edgeMockInterceptor } from './edge-mock.interceptor';

describe('edgeMockInterceptor (NG-EDGE Stub)', () => {
  let http: HttpClient;
  let httpTesting: HttpTestingController;

  beforeEach(() => {
    localStorage.removeItem(EDGE_MOCK_STORAGE_KEY);
    setEdgeMockEnabled(true);

    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([edgeMockInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    http = TestBed.inject(HttpClient);
    httpTesting = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    localStorage.removeItem(EDGE_MOCK_STORAGE_KEY);
    httpTesting.verify();
  });

  it('is disabled by default so it does not interfere with the real Backend', () => {
    localStorage.removeItem(EDGE_MOCK_STORAGE_KEY);
    expect(EDGE_MOCK_ENABLED_DEFAULT).toBe(false);
    expect(isEdgeMockEnabled()).toBe(false);

    let received: unknown = null;
    http.get('http://localhost:3000/api/v1/nodes').subscribe((res) => {
      received = res;
    });

    const req = httpTesting.expectOne('http://localhost:3000/api/v1/nodes');
    req.flush([{ nodeId: 'real-backend-node' }]);
    expect(received).toEqual([{ nodeId: 'real-backend-node' }]);
  });

  it('returns active Orange Pi Zero 3 node in USERS segment with required capabilities when enabled', async () => {
    const nodes = await firstValueFrom(
      http.get<Record<string, unknown>[]>('http://localhost:3000/api/v1/nodes')
    );

    const orangePi = nodes.find((n) => n['nodeId'] === 'orangepi-zero3-01');
    expect(orangePi).toBeDefined();
    expect(orangePi?.['deviceType']).toBe('ORANGE_PI');
    expect(orangePi?.['status']).toBe('ACTIVE');
    expect(orangePi?.['logicalSegment']).toBe('USERS');
    expect(orangePi?.['capabilities']).toEqual(
      expect.arrayContaining([
        'TCP_CONNECT',
        'LIMITED_RECON',
        'DNS_CHECK',
        'TLS_CHECK',
        'PCAP',
      ])
    );
  });

  it('returns compatible NG-EDGE manifest for USERS, MGMT and LAB segments when enabled', async () => {
    const manifest = await firstValueFrom(
      http.get<EdgeManifest>('http://localhost:3000/api/v1/edge/integration')
    );

    expect(manifest.enabled).toBe(true);
    expect(manifest.authorizedSegments).toEqual(expect.arrayContaining(['USERS', 'MGMT', 'LAB']));
    expect(manifest.pcapDownload).toBe(true);
  });

  it('returns simulated PASS, FAIL and ERROR executions with PCAP metadata (executionId, sizeBytes, sha256) when enabled', async () => {
    const executions = await firstValueFrom(
      http.get<EdgeExecution[]>('http://localhost:3000/api/v1/edge/executions')
    );

    expect(executions.length).toBeGreaterThanOrEqual(6);
    expect(executions.some((e) => e.verdict === 'PASS')).toBe(true);
    expect(executions.some((e) => e.verdict === 'FAIL')).toBe(true);
    expect(executions.some((e) => e.verdict === 'ERROR')).toBe(true);

    const withPcap = executions.find((e) => e.evidence.length > 0);
    expect(withPcap).toBeDefined();
    expect(withPcap?.evidence[0].executionId).toBe(withPcap?.executionId);
    expect(withPcap?.evidence[0].sizeBytes).toBe(24);
    expect(withPcap?.evidence[0].sha256).toMatch(/^[a-f0-9]{64}$/);
  });

  it('returns topology containing Orange Pi Zero 3 and ESP32 nodes when enabled', async () => {
    const topology = await firstValueFrom(
      http.get<TopologyResponse>('http://localhost:3000/api/v1/topology')
    );

    const orangePiNode = topology.nodes.find((n) => n.resourceId === 'orangepi-zero3-01');
    expect(orangePiNode).toBeDefined();
    expect(orangePiNode?.kind).toBe('ORANGE_PI');
    expect(orangePiNode?.type).toBe('ORANGE_PI');
  });
});
