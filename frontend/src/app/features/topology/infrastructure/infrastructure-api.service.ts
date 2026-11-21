import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { API_CONFIG } from '../../../core/api/api.config';
import { InfrastructureDraft } from './infrastructure.store';
interface Segment {
  id: string;
  name: string;
  cidr: string | null;
}
interface Asset {
  id: string;
  name: string;
  ip: string | null;
  segmentId: string;
  type: string;
}
export function infrastructureCidr(ip: string, mask: string): string {
  const network = ip
    .split('.')
    .map((value, index) => Number(value) & Number(mask.split('.')[index]))
    .join('.');
  const prefix = mask
    .split('.')
    .reduce((sum, value) => sum + Number(value).toString(2).replace(/0/g, '').length, 0);
  return `${network}/${prefix}`;
}
@Injectable({ providedIn: 'root' })
export class InfrastructureApiService {
  private readonly http = inject(HttpClient);
  private readonly base = inject(API_CONFIG).restBaseUrl;
  async publish(draft: InfrastructureDraft): Promise<{ assetId: string; segmentId: string }> {
    const assetId = String(draft.config['host']).trim();
    const name = draft.name.trim();
    if (!assetId || assetId.length > 100 || name.length > 100 || draft.alias.length > 100)
      throw new Error(
        'El servidor admite hasta 100 caracteres para host, infraestructura y alias.',
      );
    const segments = await firstValueFrom(
      this.http.get<Segment[]>(`${this.base}/topology/segments`),
    );
    let segment = segments.find((s) => s.id === name || s.name === name);
    if (!segment)
      segment = await firstValueFrom(
        this.http.post<Segment>(`${this.base}/topology/segments`, {
          id: name,
          name,
          cidr: infrastructureCidr(String(draft.config['dirIp']), String(draft.config['mask'])),
        }),
      );
    // Reconcile retries after partial failures without overwriting an existing asset.
    const assets = await firstValueFrom(this.http.get<Asset[]>(`${this.base}/topology/assets`));
    const existing = assets.find((asset) => asset.id === assetId);
    const payload = {
      id: assetId,
      name: draft.alias,
      type: draft.type,
      ip: String(draft.config['dirIp']),
      segmentId: segment.id,
    };
    if (existing) {
      if (
        existing.ip !== payload.ip ||
        existing.segmentId !== payload.segmentId ||
        existing.name !== payload.name ||
        existing.type !== payload.type
      )
        throw new Error(
          `El host '${assetId}' ya existe con otros datos. Usa otro identificador; no se sobrescribió el activo.`,
        );
    } else await firstValueFrom(this.http.post<Asset>(`${this.base}/topology/assets`, payload));
    return { assetId, segmentId: segment.id };
  }
}
