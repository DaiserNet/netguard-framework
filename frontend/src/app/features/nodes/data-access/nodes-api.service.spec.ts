import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { API_CONFIG } from '../../../core/api/api.config';
import { NodeDetailsDto } from '../models/node.model';
import { NodesApiService } from './nodes-api.service';

describe('NodesApiService', () => {
  let service: NodesApiService;
  let httpMock: HttpTestingController;

  const mockDto: NodeDetailsDto = {
    node_id: 'esp32-01',
    firmware_version: '1.0.0',
    ip: '192.168.10.2',
    logical_segment: 'VLAN_USERS',
    status: 'ACTIVE',
    last_activity_at: '2026-09-06T18:00:00.000Z',
    error_reason: null,
    registered_at: '2026-09-06T17:00:00.000Z',
    created_at: '2026-09-06T17:00:00.000Z',
    updated_at: '2026-09-06T18:00:00.000Z',
  };

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        NodesApiService,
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

    service = TestBed.inject(NodesApiService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('should fetch nodes and map DTO to domain model', () => {
    service.getNodes().subscribe((nodes) => {
      expect(nodes.length).toBe(1);
      const node = nodes[0];
      expect(node.nodeId).toBe('esp32-01');
      expect(node.firmwareVersion).toBe('1.0.0');
      expect(node.ip).toBe('192.168.10.2');
      expect(node.logicalSegment).toBe('VLAN_USERS');
      expect(node.status).toBe('ACTIVE');
      expect(node.lastActivityAt).toBe('2026-09-06T18:00:00.000Z');
      expect(node.errorReason).toBeNull();
    });

    const req = httpMock.expectOne('http://localhost:3000/nodes');
    expect(req.request.method).toBe('GET');
    req.flush([mockDto]);
  });

  it('should fetch single node by id and map DTO to domain model', () => {
    service.getNodeById('esp32-01').subscribe((node) => {
      expect(node.nodeId).toBe('esp32-01');
      expect(node.status).toBe('ACTIVE');
    });

    const req = httpMock.expectOne('http://localhost:3000/nodes/esp32-01');
    expect(req.request.method).toBe('GET');
    req.flush(mockDto);
  });
  it('preserva el inventario camelCase de Orange Pi y sus capacidades', () => {
    service.getNodes().subscribe(nodes => {
      expect(nodes[0]).toMatchObject({ nodeId: 'edge-01', nodeType: 'ORANGE_PI', firmwareVersion: '2.0', logicalSegment: 'LAB', architecture: 'arm64', capabilities: ['DNS_CHECK', 'PCAP'] });
    });
    httpMock.expectOne('http://localhost:3000/nodes').flush([{ nodeId: 'edge-01', nodeType: 'ORANGE_PI', firmwareVersion: '2.0', ip: '10.0.0.2', logicalSegment: 'LAB', status: 'ACTIVE', lastActivityAt: '2026-11-20T10:00:00Z', registeredAt: '2026-11-20T09:00:00Z', architecture: 'arm64', capabilities: ['DNS_CHECK', 'PCAP'] }]);
  });

});
