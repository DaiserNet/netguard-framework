import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../shared/infrastructure/persistence/prisma.service';
import { MqttService, type MqttStatus } from '../../shared/infrastructure/mqtt/mqtt.service';

export interface HealthReport {
  status: 'ok' | 'degraded';
  timestamp: string;
  uptimeSeconds: number;
  services: {
    backend: 'up';
    database: 'up' | 'down';
    mqtt: MqttStatus;
  };
}

/**
 * Servicio encargado de verificar la operatividad de los servicios centrales (HU-002 / NE-15 y HU-004 / NE-42).
 */
@Injectable()
export class HealthService {
  private readonly logger = new Logger(HealthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly mqtt: MqttService,
  ) {}

  async checkHealth(): Promise<HealthReport> {
    let databaseStatus: 'up' | 'down' = 'down';

    try {
      // HU-002: Ejecuta una consulta SQL nativa y liviana para confirmar conectividad real
      await this.prisma.$queryRaw`SELECT 1`;
      databaseStatus = 'up';
    } catch (error) {
      this.logger.error('Error al verificar la disponibilidad de PostgreSQL:', error);
      databaseStatus = 'down';
    }

    const mqttStatus = this.mqtt.getConnectionStatus();

    // El sistema se considera OK si la BD está UP y MQTT está UP (o disabled para desarrollo local)
    const isHealthy = databaseStatus === 'up' && mqttStatus !== 'down';

    return {
      status: isHealthy ? 'ok' : 'degraded',
      timestamp: new Date().toISOString(),
      uptimeSeconds: Math.floor(process.uptime()),
      services: {
        backend: 'up',
        database: databaseStatus,
        mqtt: mqttStatus,
      },
    };
  }
}
