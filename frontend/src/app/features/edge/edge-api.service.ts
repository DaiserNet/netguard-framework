import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { API_CONFIG } from '../../core/api/api.config';
import { EdgeCommand } from './edge-policy';
import { CreateTestCaseRequest, TestCase } from '../test-cases/models/test-case.model';
import { TestExecutionResponse } from '../dashboard/models/execution.model';
export interface PcapEvidence {
  id: string;
  fileName: string;
  fileSizeBytes: number;
  sha256Hash: string;
  status: string;
  mimeType?: string;
  createdAt?: string;
}
export interface EdgeExecution {
  executionId: string;
  testCaseId: string;
  nodeId: string;
  status: string;
  vector: string;
  verdict: string | null;
  createdAt?: string;
  nodeMetadata?: { nodeType: string; architecture: string; capabilities: string[] };
  telemetrySummary?: {
    observedResult: string;
    durationMs: number | null;
    diagnostic: string | null;
    forensicNote: string | null;
    portObservations: unknown[];
    dnsDetails: unknown;
    tlsDetails: unknown;
  } | null;
  pcapEvidences: PcapEvidence[];
}
@Injectable({ providedIn: 'root' })
export class EdgeApiService {
  private readonly http = inject(HttpClient);
  private readonly base = inject(API_CONFIG).restBaseUrl;
  create(request: CreateTestCaseRequest) {
    return this.http.post<TestCase>(`${this.base}/test-cases`, request);
  }
  execute(id: string, command: EdgeCommand) {
    return this.http.post<TestExecutionResponse>(
      `${this.base}/test-cases/${encodeURIComponent(id)}/execute`,
      command,
    );
  }
  execution(id: string) {
    return this.http.get<EdgeExecution>(`${this.base}/audits/executions/${encodeURIComponent(id)}`);
  }
  history() {
    return this.http.get<EdgeExecution[]>(`${this.base}/audits/history`, { params: { limit: 50 } });
  }
  register(request: {
    nodeId: string;
    nodeType: 'ESP32' | 'ORANGE_PI';
    firmwareVersion: string;
    ipAddress: string;
    logicalSegment: string;
  }) {
    return this.http.post(`${this.base}/nodes/register`, request);
  }
  download(id: string) {
    return this.http.get(`${this.base}/evidence/pcap/${encodeURIComponent(id)}/download`, {
      responseType: 'blob',
    });
  }
}
export async function validatePcap(blob: Blob, evidence: PcapEvidence): Promise<void> {
  if (evidence.status !== 'VERIFIED')
    throw new Error('La evidencia aún no está verificada por el servidor.');
  if (blob.size < 24 || blob.size > 5242880 || blob.size !== evidence.fileSizeBytes)
    throw new Error('El tamaño de la captura no coincide con la evidencia o supera 5 MiB.');
  const buffer = await blob.arrayBuffer();
  const magic = [...new Uint8Array(buffer, 0, 4)]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  if (!['a1b2c3d4', 'd4c3b2a1', 'a1b23c4d', '4d3cb2a1', '0a0d0d0a'].includes(magic))
    throw new Error('El archivo recibido no tiene una cabecera PCAP válida.');
  if (!globalThis.crypto?.subtle)
    throw new Error(
      'Abre la aplicación mediante HTTPS o localhost para verificar SHA-256 antes de descargar.',
    );
  const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', buffer))]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  if (hash !== evidence.sha256Hash.toLowerCase())
    throw new Error('El SHA-256 no coincide. No se descargó el archivo.');
}
