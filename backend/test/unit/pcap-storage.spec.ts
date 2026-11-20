import { BadRequestException, HttpStatus, NotFoundException, StreamableFile } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { Response } from 'express';
import type { Environment } from '../../src/config/environment';
import { ExecutionStatus, type PcapEvidence, type TestExecution } from '../../src/generated/prisma/client';
import { PcapController } from '../../src/modules/audits/evidence/pcap.controller';
import {
  MAX_PCAP_FILE_SIZE_BYTES,
  PCAP_MIME_TYPE,
  PcapService,
  sanitizePcapFileName,
} from '../../src/modules/audits/evidence/pcap.service';
import type { PrismaService } from '../../src/shared/infrastructure/persistence/prisma.service';

function buildValidLibpcapBuffer(magicHex = 'd4c3b2a1', extraPayload = 'netguard-pcap-frame'): Buffer {
  // Encabezado global libpcap de 24 bytes seguido de carga util simulada
  const header = Buffer.alloc(24, 0);
  Buffer.from(magicHex, 'hex').copy(header, 0);
  // Version mayor 2, menor 4 (little-endian cuando d4c3b2a1)
  header.writeUInt16LE(2, 4);
  header.writeUInt16LE(4, 6);
  header.writeUInt32LE(65535, 16); // snaplen
  header.writeUInt32LE(1, 20); // linktype Ethernet
  return Buffer.concat([header, Buffer.from(extraPayload, 'utf8')]);
}

function sha256Hex(buffer: Buffer): string {
  return createHash('sha256').update(buffer).digest('hex');
}

function cleanupStorageDirectory(dir: string): void {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir)) {
    const full = path.join(dir, entry);
    try {
      fs.chmodSync(full, 0o600);
    } catch {
      // Ignorar si no aplica cambio de modo en el sistema operativo
    }
  }
  fs.rmSync(dir, { recursive: true, force: true });
}

describe('PcapService y PcapController (BE-07 / HU-041)', () => {
  let service: PcapService;
  let controller: PcapController;
  let tempStorageDir: string;
  let mockPrisma: {
    testExecution: {
      findUnique: jest.Mock;
    };
    pcapEvidence: {
      findFirst: jest.Mock;
      findMany: jest.Mock;
      create: jest.Mock;
    };
  };
  let mockConfig: Partial<ConfigService<Environment, true>>;

  const sampleExecutionId = 'f5fb065f-0005-8998-fe9f-f953b9a901ff';
  const sampleNodeId = 'opi-edge-01';
  const sampleExecution: Partial<TestExecution> = {
    executionId: sampleExecutionId,
    nodeId: sampleNodeId,
    status: ExecutionStatus.RUNNING,
  };

  beforeEach(() => {
    tempStorageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'netguard-pcap-test-'));

    mockPrisma = {
      testExecution: {
        findUnique: jest.fn(),
      },
      pcapEvidence: {
        findFirst: jest.fn(),
        findMany: jest.fn(),
        create: jest.fn(),
      },
    };

    mockConfig = {
      get: jest.fn((key: string) => {
        if (key === 'PCAP_STORAGE_DIR') return tempStorageDir;
        return undefined;
      }),
    };

    service = new PcapService(
      mockPrisma as unknown as PrismaService,
      mockConfig as ConfigService<Environment, true>,
    );
    controller = new PcapController(service);
  });

  afterEach(() => {
    jest.clearAllMocks();
    cleanupStorageDirectory(tempStorageDir);
  });

  it('almacena un archivo .pcap valido con magic bytes libpcap, SHA-256 verificado y persistencia en BD', async () => {
    const pcapBuffer = buildValidLibpcapBuffer('d4c3b2a1', 'syn-ack-probe-packet');
    const hash = sha256Hex(pcapBuffer);

    mockPrisma.testExecution.findUnique.mockResolvedValueOnce(sampleExecution);
    mockPrisma.pcapEvidence.findFirst.mockResolvedValueOnce(null);
    mockPrisma.pcapEvidence.create.mockImplementationOnce(({ data }: { data: Record<string, unknown> }) =>
      Promise.resolve({
        id: '11111111-1111-4111-8111-111111111111',
        ...data,
        createdAt: new Date('2026-11-16T15:00:00Z'),
      }),
    );

    const statusMock = jest.fn();
    const mockRes = { status: statusMock } as unknown as Response;
    const result = await controller.uploadPcap(
      {
        originalname: 'capture-eth0.pcap',
        mimetype: PCAP_MIME_TYPE,
        size: pcapBuffer.length,
        buffer: pcapBuffer,
      },
      {
        executionId: sampleExecutionId,
        nodeId: sampleNodeId,
        sha256Hash: hash.toUpperCase(),
      },
      mockRes,
    );

    expect(statusMock).toHaveBeenCalledWith(HttpStatus.CREATED);
    expect(result.idempotent).toBe(false);
    expect(result.sha256Hash).toBe(hash);
    expect(result.fileSizeBytes).toBe(pcapBuffer.length);
    expect(result.status).toBe('VERIFIED');
    expect(fs.existsSync(result.storagePath)).toBe(true);
    expect(fs.readFileSync(result.storagePath).equals(pcapBuffer)).toBe(true);
  });

  it('acepta todas las variantes oficiales de magic numbers libpcap y pcapng', async () => {
    const magicVariants = ['a1b2c3d4', 'd4c3b2a1', 'a1b23c4d', '4d3cb2a1', '0a0d0d0a'];

    for (const magic of magicVariants) {
      const buffer = buildValidLibpcapBuffer(magic, `variant-${magic}`);
      const hash = sha256Hex(buffer);

      mockPrisma.testExecution.findUnique.mockResolvedValueOnce(sampleExecution);
      mockPrisma.pcapEvidence.findFirst.mockResolvedValueOnce(null);
      mockPrisma.pcapEvidence.create.mockImplementationOnce(({ data }: { data: Record<string, unknown> }) =>
        Promise.resolve({
          id: `22222222-2222-4222-8222-22222222222${magicVariants.indexOf(magic)}`,
          ...data,
          createdAt: new Date(),
        }),
      );

      const stored = await service.storePcapEvidence({
        executionId: sampleExecutionId,
        nodeId: sampleNodeId,
        sha256Hash: hash,
        file: { originalname: `${magic}.pcap`, buffer },
      });

      expect(stored.evidence.sha256Hash).toBe(hash);
    }

    expect(mockPrisma.pcapEvidence.create).toHaveBeenCalledTimes(magicVariants.length);
  });

  it('rechaza con 400 Bad Request cuando un bit del archivo fue alterado y el SHA-256 no coincide', async () => {
    const originalBuffer = buildValidLibpcapBuffer('d4c3b2a1', 'immutable-payload');
    const declaredHash = sha256Hex(originalBuffer);

    const alteredBuffer = Buffer.from(originalBuffer);
    alteredBuffer[alteredBuffer.length - 1] = alteredBuffer[alteredBuffer.length - 1] ^ 0x01;

    await expect(
      service.storePcapEvidence({
        executionId: sampleExecutionId,
        nodeId: sampleNodeId,
        sha256Hash: declaredHash,
        file: { originalname: 'altered.pcap', buffer: alteredBuffer },
      }),
    ).rejects.toThrow(BadRequestException);

    expect(mockPrisma.pcapEvidence.create).not.toHaveBeenCalled();
    expect(fs.readdirSync(tempStorageDir)).toHaveLength(0);
  });

  it('rechaza con 400 Bad Request cuando el archivo esta vacio o supera el limite de 5 MB', async () => {
    const emptyBuffer = Buffer.alloc(0);
    await expect(
      service.storePcapEvidence({
        executionId: sampleExecutionId,
        nodeId: sampleNodeId,
        sha256Hash: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
        file: { originalname: 'empty.pcap', buffer: emptyBuffer },
      }),
    ).rejects.toThrow(BadRequestException);

    const oversizedBuffer = Buffer.alloc(MAX_PCAP_FILE_SIZE_BYTES + 1, 0);
    Buffer.from('d4c3b2a1', 'hex').copy(oversizedBuffer, 0);

    await expect(
      service.storePcapEvidence({
        executionId: sampleExecutionId,
        nodeId: sampleNodeId,
        sha256Hash: sha256Hex(oversizedBuffer),
        file: { originalname: 'oversized.pcap', buffer: oversizedBuffer },
      }),
    ).rejects.toThrow(BadRequestException);

    expect(mockPrisma.pcapEvidence.create).not.toHaveBeenCalled();
  });

  it('rechaza con 400 Bad Request cuando el archivo no tiene encabezado binario libpcap o pcapng valido', async () => {
    const invalidBuffer = Buffer.from('NOT_A_VALID_PCAP_FILE_HEADER_1234567890', 'utf8');
    const hash = sha256Hex(invalidBuffer);

    await expect(
      service.storePcapEvidence({
        executionId: sampleExecutionId,
        nodeId: sampleNodeId,
        sha256Hash: hash,
        file: { originalname: 'fake.pcap', buffer: invalidBuffer },
      }),
    ).rejects.toThrow(BadRequestException);

    expect(mockPrisma.pcapEvidence.create).not.toHaveBeenCalled();
  });

  it('garantiza idempotencia ante reintentos de red sin duplicar archivos ni registros en PostgreSQL', async () => {
    const pcapBuffer = buildValidLibpcapBuffer('d4c3b2a1', 'retry-payload');
    const hash = sha256Hex(pcapBuffer);
    const existingDiskPath = path.join(tempStorageDir, `${sampleExecutionId}-${hash.slice(0, 12)}.pcap`);
    fs.writeFileSync(existingDiskPath, pcapBuffer);

    const existingRecord: PcapEvidence = {
      id: '33333333-3333-4333-8333-333333333333',
      executionId: sampleExecutionId,
      nodeId: sampleNodeId,
      fileName: 'capture.pcap',
      fileSizeBytes: pcapBuffer.length,
      sha256Hash: hash,
      storagePath: existingDiskPath,
      mimeType: PCAP_MIME_TYPE,
      status: 'VERIFIED',
      createdAt: new Date('2026-11-16T15:00:00Z'),
    };

    mockPrisma.testExecution.findUnique.mockResolvedValueOnce(sampleExecution);
    mockPrisma.pcapEvidence.findFirst.mockResolvedValueOnce(existingRecord);

    const statusMock = jest.fn();
    const mockRes = { status: statusMock } as unknown as Response;
    const result = await controller.uploadPcap(
      { originalname: 'capture.pcap', buffer: pcapBuffer },
      { executionId: sampleExecutionId, nodeId: sampleNodeId, sha256Hash: hash },
      mockRes,
    );

    expect(statusMock).toHaveBeenCalledWith(HttpStatus.OK);
    expect(result.idempotent).toBe(true);
    expect(result.id).toBe(existingRecord.id);
    expect(mockPrisma.pcapEvidence.create).not.toHaveBeenCalled();
  });

  it('rechaza con NotFoundException si executionId no existe y BadRequestException si nodeId no coincide', async () => {
    const pcapBuffer = buildValidLibpcapBuffer('d4c3b2a1', 'ownership-check');
    const hash = sha256Hex(pcapBuffer);

    mockPrisma.testExecution.findUnique.mockResolvedValueOnce(null);
    await expect(
      service.storePcapEvidence({
        executionId: sampleExecutionId,
        nodeId: sampleNodeId,
        sha256Hash: hash,
        file: { originalname: 'missing-exec.pcap', buffer: pcapBuffer },
      }),
    ).rejects.toThrow(NotFoundException);

    mockPrisma.testExecution.findUnique.mockResolvedValueOnce({
      executionId: sampleExecutionId,
      nodeId: 'otra-sonda-02',
    });
    await expect(
      service.storePcapEvidence({
        executionId: sampleExecutionId,
        nodeId: sampleNodeId,
        sha256Hash: hash,
        file: { originalname: 'wrong-node.pcap', buffer: pcapBuffer },
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('permite descarga autenticada verificando integridad en reposo y sanitiza nombres contra path traversal', async () => {
    const pcapBuffer = buildValidLibpcapBuffer('d4c3b2a1', 'download-check');
    const hash = sha256Hex(pcapBuffer);
    const sanitized = sanitizePcapFileName('../../etc/passwd/../../evil capture.pcap', sampleExecutionId);

    expect(sanitized).not.toContain('..');
    expect(sanitized).not.toContain('/');
    expect(sanitized).toBe('evil_capture.pcap');

    const diskPath = path.join(tempStorageDir, `${sampleExecutionId}-${hash.slice(0, 12)}.pcap`);
    fs.writeFileSync(diskPath, pcapBuffer);

    const record: PcapEvidence = {
      id: '44444444-4444-4444-8444-444444444444',
      executionId: sampleExecutionId,
      nodeId: sampleNodeId,
      fileName: sanitized,
      fileSizeBytes: pcapBuffer.length,
      sha256Hash: hash,
      storagePath: diskPath,
      mimeType: PCAP_MIME_TYPE,
      status: 'VERIFIED',
      createdAt: new Date('2026-11-16T15:00:00Z'),
    };

    mockPrisma.pcapEvidence.findFirst.mockResolvedValueOnce(record);

    const headers: Record<string, string> = {};
    const mockRes = {
      setHeader: jest.fn((key: string, val: string) => {
        headers[key] = val;
      }),
    } as unknown as Response;

    const streamable = await controller.downloadPcap(record.id, mockRes);

    expect(streamable).toBeInstanceOf(StreamableFile);
    expect(headers['Content-Type']).toBe(PCAP_MIME_TYPE);
    expect(headers['Content-Disposition']).toBe('attachment; filename="evil_capture.pcap"');
    expect(headers['Content-Length']).toBe(String(pcapBuffer.length));
    expect(headers['X-Checksum-Sha256']).toBe(hash);
  });
});
