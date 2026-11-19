import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { map, Observable } from 'rxjs';
import { API_CONFIG } from '../../../core/api/api.config';
import { Esp32Node, NodeDetailsDto } from '../models/node.model';

export function mapNodeDtoToDomain(dto: NodeDetailsDto): Esp32Node {
  const raw = dto as unknown as Record<string, unknown>;
  const optional = {
    ...(raw['deviceType'] !== undefined ? {deviceType: String(raw['deviceType'])} : {}),
    ...(raw['agentVersion'] !== undefined ? {agentVersion: String(raw['agentVersion'])} : {}),
    ...(Array.isArray(raw['capabilities']) ? {capabilities: raw['capabilities'].filter((v): v is string => typeof v === 'string')} : {}),
  };
  return {
    ...optional,
    nodeId: String(raw['nodeId'] ?? dto.node_id),
    firmwareVersion: String(raw['firmwareVersion'] ?? dto.firmware_version),
    ip: String(raw['ipAddress'] ?? dto.ip),
    logicalSegment: String(raw['logicalSegment'] ?? dto.logical_segment),
    status: dto.status,
    lastActivityAt: String(raw['lastActivityAt'] ?? dto.last_activity_at),
    errorReason: (raw['errorReason'] as string | null | undefined) ?? dto.error_reason ?? null,
    registeredAt: String(raw['registeredAt'] ?? dto.registered_at),
    createdAt: (raw['createdAt'] as string | undefined) ?? dto.created_at,
    updatedAt: (raw['updatedAt'] as string | undefined) ?? dto.updated_at,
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
