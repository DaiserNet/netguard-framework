import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
  Optional,
} from '@nestjs/common';
import { AuditEventsGateway } from '../events/audit-events.gateway';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../../shared/infrastructure/persistence/prisma.service';
import { TopologyService } from '../topology/topology.service';
import { NodesService } from '../nodes/nodes.service';
import { MESSAGE_PUBLISHER, type MessagePublisherPort } from '../../shared/application/ports/message-publisher.port';
import { ExecutionStatus, NodeStatus, TestVector, type TestCase, type TestExecution } from '../../generated/prisma/client';
import { AUDIT_CATALOG, type AuditTemplate } from './catalog/audit-catalog';
import { CreateTestCaseDto } from './dto/create-test-case.dto';
import { ExecuteTestCaseDto } from './dto/execute-test-case.dto';
import { TestCaseQueryDto } from './dto/test-case-query.dto';
import type {
  AuditCommandPayload,
  TestCaseResponseDto,
  TestExecutionResponseDto,
} from './dto/test-case-response.dto';
import { TestCaseNotFoundError, TargetMissingIpError } from './domain/test-case.errors';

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

    // Validación 3: Coherencia de vector y puerto
    if ((dto.vector === TestVector.CONNECTIVITY || dto.vector === TestVector.TLS_AUDIT) && !dto.port) {
      throw new BadRequestException(
        `El vector de auditoría ${dto.vector} requiere especificar obligatoriamente un puerto TCP/TLS (1-65535)`,
      );
    }

    const created = await this.prisma.testCase.create({
      data: {
        auditId: dto.auditId.trim(),
        sourceNodeId: nodeId,
        targetId: targetAsset.id,
        protocol: (dto.protocol || 'TCP').trim().toUpperCase(),
        port: dto.port ?? null,
        vector: dto.vector,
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

  async findById(id: string): Promise<TestCase & { targetIp: string | null; targetName?: string; executions: TestExecution[] }> {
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
  // 3. DESPACHO DE ÓRDENES MQTT CON IP REAL RESUELTA (HU-008 / NE-34, NE-35)
  // ---------------------------------------------------------------------------
  async executeTestCase(id: string, executeDto?: ExecuteTestCaseDto): Promise<TestExecutionResponseDto> {
    const testCase = await this.prisma.testCase.findUnique({
      where: { id },
    });

    if (!testCase) {
      throw new TestCaseNotFoundError(id);
    }

    const nodeId = (executeDto?.nodeId || testCase.sourceNodeId).trim();

    // 1. Verificar existencia y estado del nodo físico
    const node = await this.prisma.esp32Node.findUnique({
      where: { nodeId },
    });

    if (!node) {
      throw new NotFoundException(`La sonda física '${nodeId}' no está registrada en el sistema`);
    }

    if (node.status === NodeStatus.EXECUTING) {
      throw new ConflictException(
        `Conflicto de ejecución: La sonda física '${nodeId}' se encuentra actualmente ocupada (EXECUTING) en otra prueba`,
      );
    }

    if (node.status === NodeStatus.INACTIVE) {
      throw new ConflictException(
        `Sonda no disponible: La sonda física '${nodeId}' está marcada como INACTIVA (sin heartbeats recibidos recientemente)`,
      );
    }

    if (node.status === NodeStatus.ERROR) {
      throw new ConflictException(
        `Sonda en estado de error: La sonda física '${nodeId}' reportó un fallo previo (${node.errorReason || 'Sin detalle'})`,
      );
    }

    // 2. Resolver la IP Real del Objetivo desde la Topología (Fail-Fast)
    const targetAsset = await this.topologyService.validateTargetAsset(testCase.targetId);
    if (!targetAsset.ip) {
      throw new UnprocessableEntityException(
        `El activo objetivo '${testCase.targetId}' no tiene una dirección IP asignada para auditoría`,
      );
    }
    const targetIp = targetAsset.ip;

    const executionId = randomUUID();
    const now = new Date();
    const timeoutMs =
      executeDto?.timeoutMs ?? (testCase.vector === TestVector.RECONNAISSANCE ? 15000 : 5000);

    // 3. Estructurar comando MQTT con IP real resuelta
    const commandPayload: AuditCommandPayload = {
      command: 'RUN_AUDIT',
      executionId,
      testCaseId: testCase.id,
      auditId: testCase.auditId,
      nodeId,
      vector: testCase.vector,
      targetId: testCase.targetId,
      targetIp,
      protocol: testCase.protocol,
      port: testCase.port,
      parameters: {
        timeoutMs,
      },
      timestamp: now.toISOString(),
    };

    // 4. Reserva Atómica: Crear TestExecution (PENDING) y bloquear nodo a EXECUTING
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

    // 5. Despacho por broker MQTT seguro (QoS 1)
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

      this.logger.log(`✓ Orden de auditoría ${executionId} despachada por MQTT hacia ${nodeId} (${testCase.vector} -> ${targetIp}:${testCase.port ?? 'all'})`);
    } catch (publishError: unknown) {
      this.logger.error(`Fallo al despachar comando MQTT hacia ${topic}:`, publishError);

      // Compensación atómica: Marcar ejecución en ERROR y liberar el nodo a ACTIVE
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

      throw new ServiceUnavailableException(
        `Fallo al entregar la orden de auditoría al broker MQTT. La sonda '${nodeId}' ha sido liberada a ACTIVE.`,
      );
    }

    const responseDto: TestExecutionResponseDto = {
      executionId,
      testCaseId: testCase.id,
      nodeId,
      status: ExecutionStatus.SENT,
      sentAt: new Date().toISOString(),
      createdAt: now.toISOString(),
      command: commandPayload,
    };

    this.eventsGateway?.emitExecutionDispatched(responseDto);
    this.eventsGateway?.emitNodeStatusChanged({
      eventType: 'node.status.changed',
      version: 1,
      occurredAt: responseDto.sentAt,
      nodeId,
      payload: { status: NodeStatus.EXECUTING },
    });
    this.eventsGateway?.emitExecutionStatusChanged({
      eventType: 'execution.status.changed',
      version: 1,
      occurredAt: responseDto.sentAt,
      auditId: testCase.auditId,
      executionId,
      testCaseId: testCase.id,
      nodeId,
      payload: {
        sourceNodeId: testCase.sourceNodeId,
        targetId: testCase.targetId,
        expectedResult: testCase.expectedResult,
        observedResult: null,
        status: ExecutionStatus.SENT,
      },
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
