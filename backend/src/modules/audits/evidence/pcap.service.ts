import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { Environment } from '../../../config/environment';
import type { PcapEvidence } from '../../../generated/prisma/client';
import { PrismaService } from '../../../shared/infrastructure/persistence/prisma.service';

export const MAX_PCAP_FILE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB (5,242,880 bytes)
export const MIN_LIBPCAP_HEADER_BYTES = 24;
export const PCAP_MIME_TYPE = 'application/vnd.tcpdump.pcap';

// Encabezados magicos oficiales de formatos libpcap y pcapng
const VALID_PCAP_MAGIC_NUMBERS = new Set<number>([
  0xa1b2c3d4, // libpcap microsegundos (big-endian)
  0xd4c3b2a1, // libpcap microsegundos (little-endian)
  0xa1b23c4d, // libpcap nanosegundos (big-endian)
  0x4d3cb2a1, // libpcap nanosegundos (little-endian)
  0x0a0d0d0a, // pcapng Section Header Block
]);

const SHA256_HEX_REGEX = /^[a-f0-9]{64}$/;

export interface UploadedPcapFile {
  originalname?: string;
  mimetype?: string;
  size?: number;
  buffer: Buffer;
}

export interface StorePcapEvidenceInput {
  executionId: string;
  nodeId: string;
  sha256Hash: string;
  fileName?: string;
  file?: UploadedPcapFile | null;
}

export interface StorePcapEvidenceResult {
  evidence: PcapEvidence;
  idempotent: boolean;
}

export interface PcapDownloadPayload {
  evidence: PcapEvidence;
  buffer: Buffer;
}

export function sanitizePcapFileName(rawName: string | undefined, executionId: string): string {
  const normalized = (rawName || '').replace(/\\/g, '/').trim();
  const baseName = path.basename(normalized);
  const cleaned = baseName.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/^\.+/, '');

  if (!cleaned || cleaned === '.' || cleaned === '..') {
    return `${executionId}.pcap`;
  }

  const lower = cleaned.toLowerCase();
  if (lower.endsWith('.pcap') || lower.endsWith('.pcapng')) {
    return cleaned.slice(0, 255);
  }

  return `${cleaned.slice(0, 245)}.pcap`;
}

export function isValidLibpcapBuffer(buffer: Buffer): boolean {
  if (!Buffer.isBuffer(buffer) || buffer.length < MIN_LIBPCAP_HEADER_BYTES) {
    return false;
  }
  const magic = buffer.readUInt32BE(0);
  return VALID_PCAP_MAGIC_NUMBERS.has(magic);
}

/**
 * Servicio seguro de almacenamiento e inmutabilidad forense para capturas PCAP (BE-07 / NE-78).
 */
@Injectable()
export class PcapService {
  private readonly logger = new Logger(PcapService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService<Environment, true>,
  ) {}

  getStorageDirectory(): string {
    const configured = this.config.get('PCAP_STORAGE_DIR', { infer: true });
    return path.resolve(configured || 'storage/pcap');
  }

  async storePcapEvidence(input: StorePcapEvidenceInput): Promise<StorePcapEvidenceResult> {
    const executionId = (input.executionId || '').trim();
    const nodeId = (input.nodeId || '').trim();
    const expectedHash = (input.sha256Hash || '').trim().toLowerCase();
    const buffer = input.file?.buffer;

    if (!buffer || !Buffer.isBuffer(buffer) || buffer.length === 0) {
      throw new BadRequestException('El archivo PCAP es requerido y no puede estar vacio');
    }

    if (buffer.length > MAX_PCAP_FILE_SIZE_BYTES) {
      throw new BadRequestException(
        `El archivo PCAP excede el tamano maximo permitido de ${MAX_PCAP_FILE_SIZE_BYTES} bytes (5 MB)`,
      );
    }

    if (!SHA256_HEX_REGEX.test(expectedHash)) {
      throw new BadRequestException(
        'El hash sha256Hash debe ser una cadena hexadecimal SHA-256 valida de 64 caracteres',
      );
    }

    if (!isValidLibpcapBuffer(buffer)) {
      throw new BadRequestException(
        'Formato binario PCAP invalido: el archivo no contiene un encabezado libpcap o pcapng valido',
      );
    }

    const actualHash = createHash('sha256').update(buffer).digest('hex').toLowerCase();
    const actualBytes = Buffer.from(actualHash, 'hex');
    const expectedBytes = Buffer.from(expectedHash, 'hex');

    if (actualBytes.length !== expectedBytes.length || !timingSafeEqual(actualBytes, expectedBytes)) {
      this.logger.warn(
        `Discrepancia de integridad forense SHA-256 rechazada para ejecucion '${executionId}' (sonda '${nodeId}'): esperado=${expectedHash}, calculado=${actualHash}`,
      );
      throw new BadRequestException(
        'Discrepancia de integridad forense: el hash SHA-256 calculado no coincide con el declarado por la sonda',
      );
    }

    const execution = await this.prisma.testExecution.findUnique({
      where: { executionId },
    });

    if (!execution) {
      throw new NotFoundException(`La ejecucion '${executionId}' no existe en el sistema`);
    }

    if (execution.nodeId !== nodeId) {
      throw new BadRequestException(
        `Incongruencia de identidad: la ejecucion '${executionId}' pertenece a la sonda '${execution.nodeId}', no a '${nodeId}'`,
      );
    }

    const existing = await this.prisma.pcapEvidence.findFirst({
      where: {
        executionId,
        sha256Hash: actualHash,
      },
    });

    if (existing) {
      const resolvedExistingPath = this.resolveProtectedStoragePath(existing.storagePath);
      if (!fs.existsSync(resolvedExistingPath)) {
        this.writeImmutableFile(resolvedExistingPath, buffer);
      }
      this.logger.log(
        `Reintento idempotente detectado para evidencia PCAP '${existing.id}' (ejecucion='${executionId}', sha256='${actualHash}')`,
      );
      return {
        evidence: existing,
        idempotent: true,
      };
    }

    const safeDisplayFileName = sanitizePcapFileName(
      input.fileName ?? input.file?.originalname,
      executionId,
    );
    const immutableDiskFileName = `${executionId}-${actualHash.slice(0, 12)}.pcap`;
    const targetPath = this.resolveProtectedStoragePath(immutableDiskFileName);

    this.writeImmutableFile(targetPath, buffer);

    const created = await this.prisma.pcapEvidence.create({
      data: {
        executionId,
        nodeId,
        fileName: safeDisplayFileName,
        fileSizeBytes: buffer.length,
        sha256Hash: actualHash,
        storagePath: targetPath,
        mimeType: PCAP_MIME_TYPE,
        status: 'VERIFIED',
      },
    });

    this.logger.log(
      `Evidencia PCAP verificada y almacenada: id='${created.id}', executionId='${executionId}', nodeId='${nodeId}', bytes=${buffer.length}, sha256='${actualHash}'`,
    );

    return {
      evidence: created,
      idempotent: false,
    };
  }

  async getPcapEvidenceById(id: string): Promise<PcapEvidence> {
    const trimmed = id.trim();
    const evidence = await this.prisma.pcapEvidence.findFirst({
      where: {
        OR: [{ id: trimmed }, { executionId: trimmed }],
      },
    });

    if (!evidence) {
      throw new NotFoundException(`Evidencia PCAP '${id}' no encontrada`);
    }

    return evidence;
  }

  async getPcapEvidenceByExecutionId(executionId: string): Promise<PcapEvidence[]> {
    return this.prisma.pcapEvidence.findMany({
      where: { executionId: executionId.trim() },
      orderBy: { createdAt: 'desc' },
    });
  }

  async getPcapDownloadPayload(id: string): Promise<PcapDownloadPayload> {
    const evidence = await this.getPcapEvidenceById(id);
    const resolvedPath = this.resolveProtectedStoragePath(evidence.storagePath);

    if (!fs.existsSync(resolvedPath)) {
      throw new NotFoundException(
        `El archivo fisico de la evidencia PCAP '${evidence.id}' no se encuentra en el almacenamiento protegido`,
      );
    }

    const buffer = fs.readFileSync(resolvedPath);
    const storedHash = createHash('sha256').update(buffer).digest('hex').toLowerCase();

    if (storedHash !== evidence.sha256Hash.toLowerCase()) {
      this.logger.error(
        `Integridad comprometida en almacenamiento para evidencia PCAP '${evidence.id}': esperado=${evidence.sha256Hash}, actual=${storedHash}`,
      );
      throw new BadRequestException(
        'Fallo de integridad en reposo: el archivo PCAP almacenado no coincide con su hash SHA-256 original',
      );
    }

    return {
      evidence,
      buffer,
    };
  }

  private resolveProtectedStoragePath(fileOrPath: string): string {
    const baseDir = this.getStorageDirectory();
    const candidate = path.isAbsolute(fileOrPath)
      ? path.resolve(fileOrPath)
      : path.resolve(baseDir, path.basename(fileOrPath.replace(/\\/g, '/')));

    const relative = path.relative(baseDir, candidate);
    if (!relative || relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
      throw new BadRequestException('Ruta de almacenamiento PCAP fuera del directorio protegido');
    }

    return candidate;
  }

  private writeImmutableFile(targetPath: string, buffer: Buffer): void {
    const baseDir = this.getStorageDirectory();
    fs.mkdirSync(baseDir, { recursive: true, mode: 0o700 });

    if (fs.existsSync(targetPath)) {
      const existingBytes = fs.readFileSync(targetPath);
      if (existingBytes.equals(buffer)) {
        return;
      }
    }

    const temporaryPath = `${targetPath}.${randomBytes(8).toString('hex')}.tmp`;
    try {
      fs.writeFileSync(temporaryPath, buffer, { flag: 'wx', mode: 0o600 });
      fs.renameSync(temporaryPath, targetPath);
      fs.chmodSync(targetPath, 0o444);
    } finally {
      if (fs.existsSync(temporaryPath)) {
        fs.unlinkSync(temporaryPath);
      }
    }
  }
}
