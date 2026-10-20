import { isIP } from 'node:net';
import { InvalidTopologyError } from './topology.errors';
import { TopologyKind, type TopologyEndpoint } from './logical-topology';
export function requiredText(value: string, field: string, max = 100): string {
  if (typeof value !== 'string' || !value.trim() || value !== value.trim() || value.length > max) {
    throw new InvalidTopologyError(field + ' must be nonblank, trimmed and at most ' + max + ' characters');
  }
  return value;
}
export function optionalIp(value: string | null): string | null {
  if (value !== null && (typeof value !== 'string' || !isIP(value))) throw new InvalidTopologyError('Invalid IP address');
  return value;
}
export function optionalCidr(value: string | null): string | null {
  if (value === null) return null;
  const parts = typeof value === 'string' ? value.split('/') : [];
  const [ip, prefix] = parts;
  const version = ip ? isIP(ip) : 0;
  if (parts.length !== 2 || !version || !prefix || !/^\d{1,3}$/.test(prefix) || Number(prefix) > (version === 4 ? 32 : 128)) {
    throw new InvalidTopologyError('Invalid CIDR');
  }
  return value;
}
export function validateEndpoint(endpoint: TopologyEndpoint): void {
  if (!endpoint || !Object.values(TopologyKind).includes(endpoint.kind)) throw new InvalidTopologyError('Invalid endpoint kind');
  requiredText(endpoint.id, 'endpoint.id', endpoint.kind === 'ESP32' ? 50 : 100);
}
