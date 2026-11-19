import { Global, Module } from '@nestjs/common';
import { MqttService } from './mqtt.service';
import { MESSAGE_PUBLISHER } from '../../application/ports/message-publisher.port';
import { MESSAGE_SUBSCRIBER } from '../../application/ports/message-subscriber.port';

/**
 * Módulo Global de Comunicaciones MQTT.
 * Exporta MqttService y los tokens de inyección de dependencias para desacoplar el transporte.
 */
@Global()
@Module({
  providers: [
    MqttService,
    { provide: MESSAGE_PUBLISHER, useExisting: MqttService },
    { provide: MESSAGE_SUBSCRIBER, useExisting: MqttService },
  ],
  exports: [MqttService, MESSAGE_PUBLISHER, MESSAGE_SUBSCRIBER],
})
export class MqttModule {}
