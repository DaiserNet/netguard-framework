import type { JsonObject } from '../../../../shared/domain/json';

export interface AuditLog {
  /** UUIDv7 created by the node and reused for redelivery. */
  readonly idLog: string;
  readonly timestampEvento: Date;
  readonly idNodo: string;
  readonly tipoEvento: string;
  readonly estadoContencion: boolean;
  readonly marcaAguaAcademica: string;
  readonly payloadDetalles: JsonObject;
}
