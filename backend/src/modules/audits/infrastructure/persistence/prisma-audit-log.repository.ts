import { Injectable } from '@nestjs/common';
import type { AuditLogRepository } from '../../application/ports/audit-log.repository';
import type { AuditLog } from '../../domain/entities/audit-log';
import { PrismaService } from '../../../../shared/infrastructure/persistence/prisma.service';

@Injectable()
export class PrismaAuditLogRepository implements AuditLogRepository {
  constructor(private readonly prisma: PrismaService) {}

  async append(log: AuditLog): Promise<void> {
    await this.prisma.auditLog.create({
      data: {
        idLog: log.idLog,
        timestampEvento: log.timestampEvento,
        idNodo: log.idNodo,
        tipoEvento: log.tipoEvento,
        estadoContencion: log.estadoContencion,
        marcaAguaAcademica: log.marcaAguaAcademica,
        payloadDetalles: log.payloadDetalles,
      },
    });
  }
}
