import {
  Body,
  Controller,
  Get,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Res,
  StreamableFile,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { UploadPcapDto } from './dto/upload-pcap.dto';
import { PCAP_MIME_TYPE, PcapService, type UploadedPcapFile } from './pcap.service';

const MULTER_HARD_LIMIT_BYTES = 10 * 1024 * 1024;

/**
 * Controlador HTTP autenticado para carga segura y descarga de evidencias binarias PCAP (BE-07 / NE-78).
 */
@Controller('evidence/pcap')
@UseGuards(JwtAuthGuard)
export class PcapController {
  constructor(private readonly pcapService: PcapService) {}

  @Post()
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: MULTER_HARD_LIMIT_BYTES },
    }),
  )
  async uploadPcap(
    @UploadedFile() file: UploadedPcapFile | undefined,
    @Body() dto: UploadPcapDto,
    @Res({ passthrough: true }) res?: Response,
  ) {
    const result = await this.pcapService.storePcapEvidence({
      executionId: dto.executionId,
      nodeId: dto.nodeId,
      sha256Hash: dto.sha256Hash,
      fileName: dto.fileName,
      file,
    });

    res?.status(result.idempotent ? HttpStatus.OK : HttpStatus.CREATED);

    return {
      ...result.evidence,
      idempotent: result.idempotent,
    };
  }

  @Get('execution/:executionId')
  async getByExecutionId(@Param('executionId', ParseUUIDPipe) executionId: string) {
    return this.pcapService.getPcapEvidenceByExecutionId(executionId);
  }

  @Get(':id')
  async getById(@Param('id', ParseUUIDPipe) id: string) {
    return this.pcapService.getPcapEvidenceById(id);
  }

  @Get(':id/download')
  async downloadPcap(
    @Param('id', ParseUUIDPipe) id: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const { evidence, buffer } = await this.pcapService.getPcapDownloadPayload(id);
    const safeHeaderFileName = evidence.fileName.replace(/["\r\n\\/]/g, '_');

    res.setHeader('Content-Type', evidence.mimeType || PCAP_MIME_TYPE);
    res.setHeader('Content-Disposition', `attachment; filename="${safeHeaderFileName}"`);
    res.setHeader('Content-Length', String(buffer.length));
    res.setHeader('X-Checksum-Sha256', evidence.sha256Hash);

    return new StreamableFile(buffer);
  }
}
