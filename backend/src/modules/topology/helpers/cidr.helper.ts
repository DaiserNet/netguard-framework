import { isIP } from 'node:net';
import { AirGappedContainmentError, InvalidTopologyError } from '../domain/topology.errors';

// Rangos de direcciones IPv4 permitidos en el entorno Air-Gapped del laboratorio:
// RFC 1918 (Privadas): 10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16
// RFC 5737 (Test-Nets académicas y de laboratorio): 192.0.2.0/24, 198.51.100.0/24, 203.0.113.0/24
// Loopback / Interconexión: 127.0.0.0/8, 100.64.0.0/10
const ALLOWED_AIRGAPPED_PREFIXES = [
  '10.0.0.0/8',
  '172.16.0.0/12',
  '192.168.0.0/16',
  '192.0.2.0/24',
  '198.51.100.0/24',
  '203.0.113.0/24',
  '100.64.0.0/10',
  '127.0.0.0/8',
];

export function isValidIpv4(ip: string): boolean {
  return isIP(ip) === 4;
}

export function isValidCidr(cidr: string): boolean {
  if (typeof cidr !== 'string' || !cidr.includes('/')) return false;
  const parts = cidr.trim().split('/');
  if (parts.length !== 2) return false;
  const [ip, prefixStr] = parts;
  if (!isValidIpv4(ip)) return false;
  if (!/^\d{1,2}$/.test(prefixStr)) return false;
  const prefix = Number.parseInt(prefixStr, 10);
  return prefix >= 0 && prefix <= 32;
}

export function ipToInt(ip: string): number {
  return (
    ip
      .split('.')
      .map(Number)
      .reduce((acc, octet) => (acc << 8) + octet, 0) >>> 0
  );
}

export function isIpInCidr(ip: string, cidr: string): boolean {
  if (!isValidIpv4(ip) || !isValidCidr(cidr)) return false;
  const [networkIp, prefixStr] = cidr.trim().split('/');
  const prefix = Number.parseInt(prefixStr, 10);
  if (prefix === 0) return true;

  const mask = (~0 << (32 - prefix)) >>> 0;
  const netInt = (ipToInt(networkIp) & mask) >>> 0;
  const ipInt = (ipToInt(ip) & mask) >>> 0;

  return netInt === ipInt;
}

export function isPrivateOrLabIp(ip: string): boolean {
  if (!isValidIpv4(ip)) return false;
  return ALLOWED_AIRGAPPED_PREFIXES.some((cidr) => isIpInCidr(ip, cidr));
}

export function validateAirGappedContainment(ip: string): void {
  if (!isValidIpv4(ip)) {
    throw new InvalidTopologyError(`La dirección IP '${ip}' no tiene un formato IPv4 válido`);
  }
  if (!isPrivateOrLabIp(ip)) {
    throw new AirGappedContainmentError(
      `Violación de Contención Air-Gapped: La IP '${ip}' pertenece al direccionamiento público global de Internet. El sistema NetGuard solo admite direccionamiento privado (RFC 1918) y de laboratorio (RFC 5737).`,
    );
  }
}
