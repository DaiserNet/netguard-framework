import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { API_CONFIG } from '../../../core/api/api.config';
import { TopologyResponse } from '../models/topology.model';
import { TopologyApiService } from './topology-api.service';

describe('TopologyApiService', () => {
  let service: TopologyApiService;
  let httpMock: HttpTestingController;

  const mockResponse: TopologyResponse = {
    nodes: [
      {
        id: 'SEGMENT:vlan-users',
        resourceId: 'vlan-users',
        kind: 'SEGMENT',
        label: 'VLAN Users',
        type: 'INTERNAL',
        segmentId: 'SEGMENT:vlan-users',
        status: null,
        cidr: '192.168.10.0/24',
      },
      {
        id: 'ESP32:esp32-01',
        resourceId: 'esp32-01',
        kind: 'ESP32',
        label: 'esp32-01',
        type: 'ESP32',
        logicalSegment: 'vlan-users',
        segmentId: 'SEGMENT:vlan-users',
        status: 'ACTIVE',
        ip: '192.168.10.2',
      },
      {
        id: 'ASSET:db-server',
        resourceId: 'db-server',
        kind: 'ASSET',
        label: 'Database Server',
        type: 'DATABASE',
        segmentId: 'SEGMENT:vlan-db',
        status: null,
        ip: '192.168.30.10',
      },
    ],
    edges: [
      {
        id: 'edge-1',
        source: 'SEGMENT:vlan-users',
        target: 'SEGMENT:vlan-db',
        relation: 'CONNECTS',
      },
    ],
  };

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        TopologyApiService,
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: API_CONFIG,
          useValue: {
            restBaseUrl: 'http://localhost:3000',
            wsUrl: 'ws://localhost:3000/ws',
          },
        },
      ],
    });

    service = TestBed.inject(TopologyApiService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('should fetch topology and map response to domain model', () => {
    service.getTopology().subscribe((topology) => {
      expect(topology.nodes.length).toBe(3);
      expect(topology.edges.length).toBe(1);

      const segment = topology.nodes.find((n) => n.id === 'SEGMENT:vlan-users');
      expect(segment?.kind).toBe('SEGMENT');
      expect(segment?.label).toBe('VLAN Users');
      expect(segment?.cidr).toBe('192.168.10.0/24');

      const esp32 = topology.nodes.find((n) => n.id === 'ESP32:esp32-01');
      expect(esp32?.kind).toBe('ESP32');
      expect(esp32?.status).toBe('ACTIVE');
      expect(esp32?.ip).toBe('192.168.10.2');

      const asset = topology.nodes.find((n) => n.id === 'ASSET:db-server');
      expect(asset?.kind).toBe('ASSET');
      expect(asset?.type).toBe('DATABASE');

      expect(topology.edges[0].source).toBe('SEGMENT:vlan-users');
      expect(topology.edges[0].target).toBe('SEGMENT:vlan-db');
    });

    const req = httpMock.expectOne('http://localhost:3000/topology');
    expect(req.request.method).toBe('GET');
    req.flush(mockResponse);
  });
});
