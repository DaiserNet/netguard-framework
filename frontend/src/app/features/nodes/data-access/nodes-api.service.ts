import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { map, Observable } from 'rxjs';
import { API_CONFIG } from '../../../core/api/api.config';
import { Esp32Node, NodeDetailsDto } from '../models/node.model';

export function mapNodeDtoToDomain(dto: NodeDetailsDto): Esp32Node {
  return {
    nodeType: dto.nodeType ?? 'ESP32',
    capabilities: dto.capabilities ?? [],
    architecture: dto.architecture ?? null,
    nodeId: dto.nodeId ?? dto.node_id ?? '',
    firmwareVersion: dto.firmwareVersion ?? dto.firmware_version ?? '',
    ip: dto.ip,
    logicalSegment: dto.logicalSegment ?? dto.logical_segment ?? '',
    status: dto.status,
    lastActivityAt: dto.lastActivityAt ?? dto.last_activity_at ?? '',
    errorReason: dto.errorReason ?? dto.error_reason ?? null,
    registeredAt: dto.registeredAt ?? dto.registered_at ?? '',
    createdAt: dto.createdAt ?? dto.created_at ?? undefined,
    updatedAt: dto.updatedAt ?? dto.updated_at ?? undefined,
  };
}

@Injectable({
  providedIn: 'root',
})
export class NodesApiService {
  private readonly http = inject(HttpClient);
  private readonly config = inject(API_CONFIG);

  getNodes(): Observable<Esp32Node[]> {
    return this.http
      .get<NodeDetailsDto[]>(`${this.config.restBaseUrl}/nodes`)
      .pipe(map((dtos) => dtos.map(mapNodeDtoToDomain)));
  }

  getNodeById(nodeId: string): Observable<Esp32Node> {
    return this.http
      .get<NodeDetailsDto>(`${this.config.restBaseUrl}/nodes/${encodeURIComponent(nodeId)}`)
      .pipe(map(mapNodeDtoToDomain));
  }
}
