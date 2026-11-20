import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import {
  ExecutionStatus,
  NodeStatus,
  TestVector,
  type TestCase,
  type TestExecution,
} from '../../generated/prisma/client';
import { MESSAGE_PUBLISHER, type MessagePublisherPort } from '../../shared/application/ports/message-publisher.port';
import { PrismaService } from '../../shared/infrastructure/persistence/prisma.service';
import { AuditEventsGateway } from '../events/audit-events.gateway';
import { NodesService } from '../nodes/nodes.service';
import {
  AirGappedContainmentError,
  InvalidTopologyError,
  TopologyReferenceNotFoundError,
} from '../topology/domain/topology.errors';
import { isValidIpv4, validateAirGappedContainment } from '../topology/helpers/cidr.helper';
import { TopologyService } from '../topology/topology.service';
import { AUDIT_CATALOG, type AuditTemplate } from './catalog/audit-catalog';
import {
  AUDIT_COMMAND_CONTRACT_VERSION,
  DEFAULT_RECON_PORTS,
  getVectorSpec,
  isNodeCompatibleWithVector,
  validateVectorParameters,
  type AuditCommandVector,
  type DnsRecordType,
} from './catalog/capabilities.catalog';
import { TargetMissingIpError, TestCaseNotFoundError } from './domain/test-case.errors';
import { CreateTestCaseDto } from './dto/create-test-case.dto';
import { ExecuteTestCaseDto } from './dto/execute-test-case.dto';
import { TestCaseQueryDto } from './dto/test-case-query.dto';
import type {
  AuditCommandParameters,
  AuditCommandPayload,
  TestCaseResponseDto,
  TestExecutionResponseDto,
} from './dto/test-case-response.dto';

@Injectable()
export class TestCasesService {
  private readonly logger = new Logger(TestCasesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly topologyService: TopologyService,
    private readonly nodesService: NodesService,
    @Inject(MESSAGE_PUBLISHER)
    private readonly messagePublisher: MessagePublisherPort,
    @Optional()
    private readonly eventsGateway?: AuditEventsGateway,
  ) {}

  // ---------------------------------------------------------------------------
  // 1. CATÁLOGO DE PLANTILLAS DE AUDITORÍA (RESUELVE DEFICIENCIA 1)
  // ---------------------------------------------------------------------------
  getCatalog(): readonly AuditTemplate[] {
    return AUDIT_CATALOG;
  }

  // ---------------------------------------------------------------------------
  // 2. DEFINICIÓN DE CASOS DE PRUEBA (RESUELVE DEFICIENCIA 2)
  // ---------------------------------------------------------------------------
  async createTestCase(dto: CreateTestCaseDto): Promise<TestCaseResponseDto> {
    const nodeId = dto.sourceNodeId.trim();
    const targetId = dto.targetId.trim();

    // Validación 1: Comprobar que la sonda física existe registrada
    const node = await this.prisma.esp32Node.findUnique({
      where: { nodeId },
    });
    if (!node) {
      throw new NotFoundException(`La sonda física '${nodeId}' no está registrada en el sistema`);
    }

    // Validación 2: Comprobar que el activo objetivo existe en la topología real y tiene IP asignada
    const targetAsset = await this.topologyService.validateTargetAsset(targetId);
    if (!targetAsset.ip) {
      throw new TargetMissingIpError(targetId);
    }

    const requestedVector = String(dto.vector).trim().toUpperCase();

    // Validación 3: Coherencia de vector y puerto
    if (
      (requestedVector === TestVector.CONNECTIVITY ||
        requestedVector === TestVector.TLS_AUDIT ||
        requestedVector === 'TCP_CONNECT' ||
        requestedVector === 'TLS_CHECK') &&
      !dto.port
    ) {
      throw new BadRequestException(
        `El vector de auditoría ${dto.vector} requiere especificar obligatoriamente un puerto TCP/TLS (1-65535)`,
      );
    }

    const persistedVector: TestVector =
      requestedVector === TestVector.RECONNAISSANCE || requestedVector === 'LIMITED_RECON'
        ? TestVector.RECONNAISSANCE
        : requestedVector === TestVector.TLS_AUDIT || requestedVector === 'TLS_CHECK'
          ? TestVector.TLS_AUDIT
          : requestedVector === TestVector.HID
            ? TestVector.HID
            : TestVector.CONNECTIVITY;

    const effectiveProtocol =
      requestedVector === 'DNS_CHECK' && (!dto.protocol || dto.protocol.toUpperCase() === 'TCP')
        ? 'DNS'
        : requestedVector === 'TLS_CHECK' && (!dto.protocol || dto.protocol.toUpperCase() === 'TCP')
          ? 'TLS'
          : (dto.protocol || 'TCP').trim().toUpperCase();

    const effectivePort =
      dto.port ?? (requestedVector === 'DNS_CHECK' ? 53 : null);

    const created = await this.prisma.testCase.create({
      data: {
        auditId: dto.auditId.trim(),
        sourceNodeId: nodeId,
        targetId: targetAsset.id,
        protocol: effectiveProtocol,
        port: effectivePort,
        vector: persistedVector,
        expectedResult: dto.expectedResult,
      },
    });

    return {
      id: created.id,
      auditId: created.auditId,
      sourceNodeId: created.sourceNodeId,
      targetId: created.targetId,
      targetIp: targetAsset.ip,
      targetName: targetAsset.name,
      protocol: created.protocol,
      port: created.port,
      vector: created.vector,
      expectedResult: created.expectedResult,
      createdAt: created.createdAt.toISOString(),
    };
  }

  async findAll(query?: TestCaseQueryDto): Promise<TestCaseResponseDto[]> {
    const cases = await this.prisma.testCase.findMany({
      where: {
        ...(query?.auditId ? { auditId: query.auditId.trim() } : {}),
        ...(query?.sourceNodeId ? { sourceNodeId: query.sourceNodeId.trim() } : {}),
        ...(query?.targetId ? { targetId: query.targetId.trim() } : {}),
        ...(query?.vector ? { vector: query.vector } : {}),
      },
      orderBy: { createdAt: 'desc' },
    });

    if (cases.length === 0) return [];

    const targetIds = [...new Set(cases.map((c) => c.targetId))];
    const assets = await this.prisma.networkAsset.findMany({
      where: { id: { in: targetIds } },
    });
    const assetMap = new Map(assets.map((a) => [a.id, a]));

    return cases.map((c) => {
      const asset = assetMap.get(c.targetId);
      return {
        id: c.id,
        auditId: c.auditId,
        sourceNodeId: c.sourceNodeId,
        targetId: c.targetId,
        targetIp: asset?.ip ?? null,
        targetName: asset?.name,
        protocol: c.protocol,
        port: c.port,
        vector: c.vector,
        expectedResult: c.expectedResult,
        createdAt: c.createdAt.toISOString(),
      };
    });
  }

  async findById(
    id: string,
  ): Promise<TestCase & { targetIp: string | null; targetName?: string; executions: TestExecution[] }> {
    const testCase = await this.prisma.testCase.findUnique({
      where: { id },
      include: {
        executions: {
          orderBy: { createdAt: 'desc' },
          take: 10,
        },
      },
    });

    if (!testCase) {
      throw new TestCaseNotFoundError(id);
    }

    const asset = await this.prisma.networkAsset.findUnique({
      where: { id: testCase.targetId },
    });

    return {
      ...testCase,
      targetIp: asset?.ip ?? null,
      targetName: asset?.name,
    };
  }

  // ---------------------------------------------------------------------------
  // 3. MOTOR DE POLÍTICAS DE AUDITORÍA Y DESPACHO SEGÚN CAPABILITIES (BE-04 / NE-75)
  // ---------------------------------------------------------------------------
  async executeTestCase(id: string, executeDto?: ExecuteTestCaseDto): Promise<TestExecutionResponseDto> {
    const testCase = await this.prisma.testCase.findUnique({
      where: { id },
    });

    if (!testCase) {
      throw new TestCaseNotFoundError(id);
    }

    const nodeId = (executeDto?.nodeId || testCase.sourceNodeId).trim();

    // 1. Verificar existencia y disponibilidad (ACTIVE) del nodo físico/edge
    const node = await this.prisma.esp32Node.findUnique({
      where: { nodeId },
    });

    if (!node) {
      this.logger.warn(`[Politica Despacho] Rechazado: Sonda '${nodeId}' no registrada en el inventario`);
      throw new NotFoundException(`La sonda física '${nodeId}' no está registrada en el sistema`);
    }

    if (node.status === NodeStatus.EXECUTING) {
      this.logger.warn(
        `[Politica Despacho] Rechazado: Sonda '${nodeId}' (${node.nodeType}) ocupada en estado EXECUTING`,
      );
      throw new ConflictException(
        `Conflicto de ejecución: La sonda física '${nodeId}' se encuentra actualmente ocupada (EXECUTING) en otra prueba`,
      );
    }

    if (node.status === NodeStatus.INACTIVE) {
      this.logger.warn(
        `[Politica Despacho] Rechazado: Sonda '${nodeId}' (${node.nodeType}) no disponible en estado INACTIVE`,
      );
      throw new ConflictException(
        `Sonda no disponible: La sonda física '${nodeId}' está marcada como INACTIVA (sin heartbeats recibidos recientemente)`,
      );
    }

    if (node.status === NodeStatus.ERROR) {
      this.logger.warn(
        `[Politica Despacho] Rechazado: Sonda '${nodeId}' (${node.nodeType}) en estado ERROR (${node.errorReason || 'Sin detalle'})`,
      );
      throw new ConflictException(
        `Sonda en estado de error: La sonda física '${nodeId}' reportó un fallo previo (${node.errorReason || 'Sin detalle'})`,
      );
    }

    // 2. Determinar vector efectivo y validar compatibilidad de capabilities (HTTP 422)
    const effectiveVector: string = executeDto?.vector
      ? executeDto.vector.trim().toUpperCase()
      : testCase.protocol?.toUpperCase() === 'DNS' && String(testCase.vector) === TestVector.CONNECTIVITY
        ? 'DNS_CHECK'
        : String(testCase.vector).trim().toUpperCase();

    const compatibility = isNodeCompatibleWithVector(node, effectiveVector);
    if (!compatibility.compatible) {
      this.logger.warn(`[Politica Capabilities] Comando rechazado: ${compatibility.reason}`);
      throw new UnprocessableEntityException(compatibility.reason);
    }

    const vectorSpec = getVectorSpec(effectiveVector)!;

    // 3. Validar topología autorizada, destino IP, servidor DNS, puertos y duración
    const effectiveTargetId = (executeDto?.targetId || testCase.targetId).trim();
    const targetAsset = await this.topologyService.validateTargetAsset(effectiveTargetId);
    if (!targetAsset.ip) {
      this.logger.warn(
        `[Politica Topologia] Rechazado: El activo objetivo '${effectiveTargetId}' carece de direccion IP`,
      );
      throw new UnprocessableEntityException(
        `El activo objetivo '${effectiveTargetId}' no tiene una dirección IP asignada para auditoría`,
      );
    }

    try {
      validateAirGappedContainment(targetAsset.ip);
    } catch (error) {
      const msg = (error as Error).message;
      this.logger.warn(`[Politica Contencion] Destino rechazado ('${targetAsset.ip}'): ${msg}`);
      throw new UnprocessableEntityException(msg);
    }

    let targetIp = targetAsset.ip;

    const rawDnsServer = executeDto?.dnsServer ?? executeDto?.parameters?.dnsServer;
    if (rawDnsServer !== undefined) {
      const dnsServerTrimmed = rawDnsServer.trim();
      if (!dnsServerTrimmed) {
        throw new BadRequestException('El parametro dnsServer no puede ser una cadena vacia');
      }

      if (isValidIpv4(dnsServerTrimmed)) {
        try {
          validateAirGappedContainment(dnsServerTrimmed);
        } catch (error) {
          const msg = (error as Error).message;
          this.logger.warn(`[Politica DNS] Servidor DNS externo rechazado ('${dnsServerTrimmed}'): ${msg}`);
          throw new UnprocessableEntityException(msg);
        }
        targetIp = dnsServerTrimmed;
      } else {
        try {
          const dnsAsset = await this.topologyService.validateTargetAsset(dnsServerTrimmed);
          if (!dnsAsset.ip) {
            throw new UnprocessableEntityException(
              `El servidor DNS '${dnsServerTrimmed}' no tiene una dirección IP asignada en la topología`,
            );
          }
          validateAirGappedContainment(dnsAsset.ip);
          targetIp = dnsAsset.ip;
        } catch (error) {
          if (
            error instanceof TopologyReferenceNotFoundError ||
            error instanceof AirGappedContainmentError ||
            error instanceof InvalidTopologyError
          ) {
            this.logger.warn(
              `[Politica DNS] Servidor DNS no autorizado ('${dnsServerTrimmed}'): ${error.message}`,
            );
            throw new UnprocessableEntityException(error.message);
          }
          throw error;
        }
      }
    }

    const rawPorts = executeDto?.ports ?? executeDto?.parameters?.ports;
    const rawDurationSeconds =
      executeDto?.durationSeconds ??
      executeDto?.captureDurationSeconds ??
      executeDto?.parameters?.durationSeconds;

    const effectivePort: number | null =
      executeDto?.port !== undefined
        ? executeDto.port
        : effectiveVector === 'LIMITED_RECON' || effectiveVector === 'RECONNAISSANCE'
          ? null
          : (testCase.port ?? vectorSpec.defaultPort);

    const timeoutMs =
      executeDto?.timeoutMs ??
      executeDto?.parameters?.timeoutMs ??
      (rawDurationSeconds !== undefined ? rawDurationSeconds * 1000 : vectorSpec.defaultTimeoutMs);

    const domain = executeDto?.domain ?? executeDto?.parameters?.dnsQuery?.domain;
    const recordType = (
      executeDto?.recordType ??
      executeDto?.parameters?.dnsQuery?.recordType ??
      'A'
    ).toUpperCase() as DnsRecordType;
    const tlsHostname =
      executeDto?.tlsHostname ??
      executeDto?.hostname ??
      executeDto?.sni ??
      executeDto?.parameters?.tlsHostname;
    const verifyCertificate =
      executeDto?.verifyCertificate ?? executeDto?.parameters?.verifyCertificate;
    const maxPackets =
      executeDto?.maxPackets ??
      executeDto?.packetCount ??
      executeDto?.parameters?.pcapConfig?.packetCount;
    const pcapFilter = executeDto?.pcapFilter ?? executeDto?.parameters?.pcapConfig?.filter;
    const pcapInterface = executeDto?.interface ?? executeDto?.parameters?.pcapConfig?.interface;
    const snaplen = executeDto?.snaplen ?? executeDto?.parameters?.pcapConfig?.snaplen;

    const paramValidation = validateVectorParameters(effectiveVector, {
      port: effectivePort,
      ports: rawPorts,
      timeoutMs,
      durationSeconds: rawDurationSeconds,
      domain,
      recordType,
      hostname: tlsHostname,
      maxPackets,
      snaplen,
      pcapInterface,
    });

    if (!paramValidation.valid) {
      const reason = paramValidation.errors.join('; ');
      this.logger.warn(
        `[Politica Parametros] Comando rechazado para sonda '${nodeId}' (${effectiveVector}): ${reason}`,
      );
      throw new UnprocessableEntityException(`Parámetros de auditoría no autorizados: ${reason}`);
    }

    // 4. Construir comando MQTT conforme a contracts/commands/audit-command.schema.json
    const executionId = randomUUID();
    const commandId = randomUUID();
    const now = new Date();
    const expiresAt = new Date(now.getTime() + timeoutMs).toISOString();

    const effectiveProtocol = executeDto?.protocol
      ? executeDto.protocol.trim().toUpperCase()
      : effectiveVector === 'DNS_CHECK'
        ? 'DNS'
        : effectiveVector === 'TLS_CHECK' || effectiveVector === 'TLS_AUDIT'
          ? 'TLS'
          : (testCase.protocol || vectorSpec.defaultProtocol).trim().toUpperCase();

    const parameters: AuditCommandParameters = {
      timeoutMs,
      commandId,
      contractVersion: AUDIT_COMMAND_CONTRACT_VERSION,
      expiresAt,
    };

    if (
      effectiveVector === 'LIMITED_RECON' ||
      effectiveVector === 'RECONNAISSANCE' ||
      effectiveVector === 'TCP_PORT_CHECK'
    ) {
      if (Array.isArray(rawPorts) && rawPorts.length > 0) {
        parameters.ports = [...rawPorts];
      } else if (effectiveVector === 'LIMITED_RECON' || effectiveVector === 'RECONNAISSANCE') {
        parameters.ports = [...DEFAULT_RECON_PORTS];
      } else if (effectivePort !== null && effectivePort !== undefined) {
        parameters.ports = [effectivePort];
      }
    }

    if (effectiveVector === 'DNS_CHECK') {
      parameters.dnsQuery = {
        domain: (domain || `${effectiveTargetId}.netguard.local`).trim(),
        recordType,
      };
      if (rawDnsServer) {
        parameters.dnsServer = rawDnsServer.trim();
      }
    }

    if (effectiveVector === 'TLS_CHECK' || effectiveVector === 'TLS_AUDIT') {
      parameters.tlsHostname = (tlsHostname || `${effectiveTargetId}.netguard.local`).trim();
      if (verifyCertificate !== undefined) {
        parameters.verifyCertificate = verifyCertificate;
      }
    }

    if (effectiveVector === 'PCAP') {
      parameters.pcapConfig = {
        interface: (pcapInterface || 'eth0').trim(),
        ...(pcapFilter
          ? { filter: pcapFilter.trim() }
          : effectivePort !== null
            ? { filter: `tcp and port ${effectivePort}` }
            : {}),
        packetCount: maxPackets ?? 50,
        snaplen: snaplen ?? 1514,
      };
      if (rawDurationSeconds !== undefined) {
        parameters.durationSeconds = rawDurationSeconds;
      }
    }

    const commandPayload: AuditCommandPayload = {
      command: 'RUN_AUDIT',
      executionId,
      testCaseId: testCase.id,
      auditId: testCase.auditId,
      nodeId,
      vector: effectiveVector as AuditCommandVector,
      targetId: effectiveTargetId,
      targetIp,
      protocol: effectiveProtocol,
      port: effectivePort,
      parameters,
      timestamp: now.toISOString(),
    };

    // 5. Reserva Atómica: Crear TestExecution (PENDING) y bloquear nodo a EXECUTING
    await this.prisma.$transaction([
      this.prisma.testExecution.create({
        data: {
          executionId,
          testCaseId: testCase.id,
          nodeId,
          status: ExecutionStatus.PENDING,
          createdAt: now,
          updatedAt: now,
        },
      }),
      this.prisma.esp32Node.update({
        where: { nodeId },
        data: {
          status: NodeStatus.EXECUTING,
          lastActivityAt: now,
        },
      }),
    ]);

    // 6. Despacho por broker MQTT seguro (QoS 1, retain: false)
    const topic = `netguard/nodes/${nodeId}/command`;
    try {
      await this.messagePublisher.publish(topic, JSON.stringify(commandPayload));

      await this.prisma.testExecution.update({
        where: { executionId },
        data: {
          status: ExecutionStatus.SENT,
          sentAt: new Date(),
        },
      });

      this.logger.log(
        `✓ Orden de auditoría ${executionId} (cmd=${commandId}) despachada por MQTT hacia ${nodeId} (${effectiveVector} -> ${targetIp}:${effectivePort ?? 'all'})`,
      );
    } catch (publishError: unknown) {
      this.logger.error(`Fallo al despachar comando MQTT hacia ${topic}:`, publishError);

      // Compensacion atomica: Marcar ejecucion en ERROR y liberar el nodo a ACTIVE
      await this.prisma.$transaction([
        this.prisma.testExecution.update({
          where: { executionId },
          data: {
            status: ExecutionStatus.ERROR,
            errorCode: 'MQTT_DISPATCH_FAILED',
          },
        }),
        this.prisma.esp32Node.update({
          where: { nodeId },
          data: {
            status: NodeStatus.ACTIVE,
          },
        }),
      ]);

      this.eventsGateway?.emitExecutionLifecycle?.({
        executionId,
        auditId: testCase.auditId,
        testCaseId: testCase.id,
        nodeId,
        nodeType: node.nodeType,
        sourceNodeId: testCase.sourceNodeId,
        targetId: effectiveTargetId,
        vector: effectiveVector,
        status: ExecutionStatus.ERROR,
        verdict: 'ERROR',
        expectedResult: testCase.expectedResult,
        errorCode: 'MQTT_DISPATCH_FAILED',
        timestamp: new Date().toISOString(),
      });

      throw new ServiceUnavailableException(
        `Fallo al entregar la orden de auditoria al broker MQTT. La sonda '${nodeId}' ha sido liberada a ACTIVE.`,
      );
    }

    const sentAtIso = new Date().toISOString();
    const responseDto: TestExecutionResponseDto = {
      executionId,
      commandId,
      contractVersion: AUDIT_COMMAND_CONTRACT_VERSION,
      expiresAt,
      testCaseId: testCase.id,
      nodeId,
      status: ExecutionStatus.SENT,
      dispatchStatus: 'DISPATCHED',
      sentAt: sentAtIso,
      createdAt: now.toISOString(),
      command: commandPayload,
    };

    this.eventsGateway?.emitExecutionDispatched({
      ...responseDto,
      auditId: testCase.auditId,
      nodeType: node.nodeType,
      sourceNodeId: testCase.sourceNodeId,
      targetId: effectiveTargetId,
      vector: effectiveVector,
      expectedResult: testCase.expectedResult,
    });
    return responseDto;
  }

  async findExecutionById(executionId: string): Promise<TestExecution | null> {
    const execution = await this.prisma.testExecution.findUnique({
      where: { executionId },
      include: {
        testCase: true,
        node: true,
      },
    });

    if (!execution) {
      throw new NotFoundException(`Ejecución con ID '${executionId}' no encontrada`);
    }

    return execution;
  }
}
