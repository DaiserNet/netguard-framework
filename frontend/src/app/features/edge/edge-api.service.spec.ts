import { afterEach, describe, expect, it, vi } from 'vitest';
import { validatePcap, PcapEvidence } from './edge-api.service';
const evidence: PcapEvidence = {
  id: 'pcap',
  fileName: 'capture.pcap',
  status: 'VERIFIED',
  fileSizeBytes: 24,
  sha256Hash: '00'.repeat(32),
};
function blob(magic = [0xd4, 0xc3, 0xb2, 0xa1]): Blob {
  const bytes = new Uint8Array(24);
  bytes.set(magic);
  return { size: 24, arrayBuffer: async () => bytes.buffer } as Blob;
}
describe('Verificacion PCAP antes de guardar', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('rechaza una evidencia no verificada y un tamano distinto', async () => {
    await expect(validatePcap(blob(), { ...evidence, status: 'PENDING' })).rejects.toThrow(
      'verificada',
    );
    await expect(validatePcap(blob(), { ...evidence, fileSizeBytes: 25 })).rejects.toThrow('tama');
  });
  it('rechaza un archivo sin cabecera PCAP', async () => {
    await expect(validatePcap(blob([0, 0, 0, 0]), evidence)).rejects.toThrow('cabecera');
  });
  it('compara SHA-256 y rechaza capturas alteradas', async () => {
    const digest = vi.fn().mockResolvedValue(new Uint8Array(32).buffer);
    vi.stubGlobal('crypto', { subtle: { digest } });
    await expect(validatePcap(blob(), evidence)).resolves.toBeUndefined();
    expect(digest).toHaveBeenCalledWith('SHA-256', expect.any(ArrayBuffer));
    await expect(
      validatePcap(blob(), { ...evidence, sha256Hash: 'ff'.repeat(32) }),
    ).rejects.toThrow('SHA-256');
  });
  it('explica el requisito de HTTPS cuando Web Crypto no esta disponible', async () => {
    vi.stubGlobal('crypto', {});
    await expect(validatePcap(blob(), evidence)).rejects.toThrow('HTTPS');
  });
});
