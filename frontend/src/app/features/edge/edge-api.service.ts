import { inject, Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { API_CONFIG } from '../../core/api/api.config';
import { AuthFacade } from '../../core/auth/facades/auth.facade';
import {
  EDGE_VERSION,
  EdgeCreateTest,
  EdgeManifest,
  EdgeRegistration,
  EdgeEvidence,
  parseExecution,
  parseManifest,
  normalizeEdgeNode,
} from './edge.models';
/** Proposed routes are centralized; the compatibility probe must succeed before writes or PCAP reads. */
export const EDGE_ROUTES = {
  manifest: 'edge/integration',
  history: 'edge/executions',
  registration: 'nodes/register',
  tests: 'test-cases',
  content: 'edge/evidence',
};
@Injectable({ providedIn: 'root' })
export class EdgeApiService {
  private http = inject(HttpClient);
  private config = inject(API_CONFIG);
  private auth = inject(AuthFacade);
  private base() {
    return this.config.restBaseUrl.replace(/\/$/, '');
  }
  private url(path: string) {
    return `${this.base()}/${path}`;
  }
  async probe(): Promise<EdgeManifest> {
    return parseManifest(
      await firstValueFrom(this.http.get<unknown>(this.url(EDGE_ROUTES.manifest))),
    );
  }
  async nodes() {
    const values = await firstValueFrom(this.http.get<unknown[]>(this.url('nodes')));
    if (!Array.isArray(values)) throw Error('Inventario inválido.');
    return values.map(normalizeEdgeNode);
  }
  private ready(manifest: EdgeManifest | null) {
    if (!manifest || !manifest.enabled || manifest.contractVersion !== EDGE_VERSION)
      throw Error('Primero comprueba la compatibilidad del backend Edge.');
  }
  async register(body: EdgeRegistration, manifest: EdgeManifest | null) {
    this.ready(manifest);
    return normalizeEdgeNode(
      await firstValueFrom(this.http.post<unknown>(this.url(EDGE_ROUTES.registration), body)),
    );
  }
  async dispatch(body: EdgeCreateTest, manifest: EdgeManifest | null) {
    this.ready(manifest);
    const test = await firstValueFrom(
      this.http.post<{ contractVersion: string; testId: string }>(
        this.url(EDGE_ROUTES.tests),
        body,
      ),
    );
    if (
      test.contractVersion !== EDGE_VERSION ||
      !test.testId ||
      !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,99}$/.test(test.testId)
    )
      throw Error(
        'Caso creado, pero su respuesta es incompatible. Consulta los casos antes de reintentar.',
      );
    try {
      return parseExecution(
        await firstValueFrom(
          this.http.post<unknown>(
            this.url(`test-cases/${encodeURIComponent(test.testId)}/execute`),
            { nodeId: body.sourceNodeId, timeoutMs: body.parameters.durationMs },
          ),
        ),
      );
    } catch (error) {
      throw Error(
        `El caso ${test.testId} fue creado. No se confirmó el despacho: ${error instanceof Error ? error.message : 'consulta el historial antes de reintentar.'}`,
      );
    }
  }
  async history(manifest: EdgeManifest | null) {
    this.ready(manifest);
    const rows = await firstValueFrom(this.http.get<unknown[]>(this.url(EDGE_ROUTES.history)));
    if (!Array.isArray(rows)) throw Error('Historial incompatible.');
    return rows.map(parseExecution);
  }
  async pcap(e: EdgeEvidence, manifest: EdgeManifest | null): Promise<Uint8Array> {
    this.ready(manifest);
    if (
      !manifest?.pcapDownload ||
      e.status !== 'VERIFIED' ||
      e.sizeBytes > manifest.maxEvidenceBytes
    )
      throw Error('La descarga PCAP no está habilitada.');
    // fetch streams a bounded response and rejects redirects; credentials never leave the configured API origin.
    const response = await fetch(
      this.url(`${EDGE_ROUTES.content}/${encodeURIComponent(e.evidenceId)}/content`),
      {
        headers: { Authorization: `Bearer ${this.auth.token()}` },
        redirect: 'error',
        signal: AbortSignal.timeout(30000),
      },
    );
    if (response.status === 401) this.auth.logout();
    if (!response.ok) throw Error(`Descarga denegada (HTTP ${response.status}).`);
    if (response.headers.get('Content-Type')?.split(';')[0] !== 'application/vnd.tcpdump.pcap')
      throw Error('Tipo de archivo inesperado.');
    const reader = response.body?.getReader();
    if (!reader) throw Error('Descarga vacía.');
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.length;
        if (size > Math.min(manifest.maxEvidenceBytes, e.sizeBytes)) {
          await reader.cancel();
          throw Error('La descarga excede el tamaño autorizado.');
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const part of chunks) {
      bytes.set(part, offset);
      offset += part.length;
    }
    return bytes;
  }
}
