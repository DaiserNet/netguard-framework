import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { map, Observable } from 'rxjs';
import { API_CONFIG } from '../../../core/api/api.config';
import { NodeStatus } from '../../nodes/models/node.model';
import {
  LogicalTopology,
  TopologyKind,
  TopologyNode,
  TopologyResponse,
} from '../models/topology.model';

export function mapTopologyResponseToDomain(response: TopologyResponse): LogicalTopology {
  return {
    nodes: response.nodes.map((n): TopologyNode => ({
      id: n.id,
      resourceId: n.resourceId,
      kind: n.kind as TopologyKind,
      label: n.label,
      type: n.type,
      segmentId: n.segmentId,
      status: (n.status as NodeStatus) ?? null,
      logicalSegment: n.logicalSegment,
      ip: n.ip,
      cidr: n.cidr,
    })),
    edges: response.edges.map((e) => ({
      id: e.id,
      source: e.source,
      target: e.target,
      relation: e.relation,
    })),
  };
}

@Injectable({
  providedIn: 'root',
})
export class TopologyApiService {
  private readonly http = inject(HttpClient);
  private readonly config = inject(API_CONFIG);

  getTopology(): Observable<LogicalTopology> {
    return this.http
      .get<TopologyResponse>(`${this.config.restBaseUrl}/topology`)
      .pipe(map(mapTopologyResponseToDomain));
  }
}
