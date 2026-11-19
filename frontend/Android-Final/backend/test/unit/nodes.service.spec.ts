import { NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NodesService } from '../../src/modules/nodes/nodes.service';
import { NodeStatus, type Esp32Node } from '../../src/generated/prisma/client';
import type { PrismaService } from '../../src/shared/infrastructure/persistence/prisma.service';
import type { MessageSubscriberPort } from '../../src/shared/application/ports/message-subscriber.port';
import { Environment } from '../../src/config/environment';
describe('NodesService (NE-30 / HU-003, NE-21 / HU-005, NE-52)', () => {
    let service: NodesService;
    let mockPrisma: {
        esp32Node: {
            upsert: jest.Mock;
            findMany: jest.Mock;
            findUnique: jest.Mock;
            update: jest.Mock;
            updateMany: jest.Mock;
        };
    };
    let mockConfig: Partial<ConfigService<Environment, true>>;
    let mockSubscriber: Partial<MessageSubscriberPort>;
    const sampleNode: Esp32Node = {
        nodeId: 'node-esp32-01',
        firmwareVersion: '1.0.0',
        ip: '192.168.1.50',
        logicalSegment: 'VLAN-10-OPERACIONES',
        status: NodeStatus.ACTIVE,
        lastActivityAt: new Date('2026-10-28T12:00:00Z'),
        errorReason: null,
        registeredAt: new Date('2026-10-28T12:00:00Z'),
        createdAt: new Date('2026-10-28T12:00:00Z'),
        updatedAt: new Date('2026-10-28T12:00:00Z'),
    };
    beforeEach(() => {
        mockPrisma = {
            esp32Node: {
                upsert: jest.fn(),
                findMany: jest.fn(),
                findUnique: jest.fn(),
                update: jest.fn(),
                updateMany: jest.fn(),
            },
        };
        mockConfig = {
            get: jest.fn((key: string) => {
                if (key === 'NODE_HEARTBEAT_TIMEOUT_MS')
                    return 15000;
                return undefined;
            }),
        };
        mockSubscriber = {
            subscribe: jest.fn().mockResolvedValue(undefined),
            unsubscribe: jest.fn().mockResolvedValue(undefined),
        };
        service = new NodesService(mockPrisma as unknown as PrismaService, mockConfig as ConfigService<Environment, true>, mockSubscriber as MessageSubscriberPort);
    });
    afterEach(() => {
        jest.clearAllMocks();
    });
    describe('Registro e Idempotencia (NE-30 / HU-003)', () => {
        it('registra una nueva sonda física mediante upsert y estado inicial ACTIVE', async () => {
            mockPrisma.esp32Node.upsert.mockResolvedValueOnce(sampleNode);
            const dto = {
                nodeId: 'node-esp32-01',
                firmwareVersion: '1.0.0',
                ipAddress: '192.168.1.50',
                logicalSegment: 'VLAN-10-OPERACIONES',
            };
            const result = await service.register(dto);
            expect(result).toEqual(sampleNode);
            expect(mockPrisma.esp32Node.upsert).toHaveBeenCalledWith(expect.objectContaining({
                where: { nodeId: 'node-esp32-01' },
                create: expect.objectContaining({
                    nodeId: 'node-esp32-01',
                    firmwareVersion: '1.0.0',
                    ip: '192.168.1.50',
                    logicalSegment: 'VLAN-10-OPERACIONES',
                    status: NodeStatus.ACTIVE,
                }) as unknown,
                update: expect.objectContaining({
                    firmwareVersion: '1.0.0',
                    ip: '192.168.1.50',
                    logicalSegment: 'VLAN-10-OPERACIONES',
                    status: NodeStatus.ACTIVE,
                }) as unknown,
            }) as unknown);
        });
        it('actualiza datos y reestablece ACTIVE al reconectarse sin duplicar registros', async () => {
            const updatedNode = { ...sampleNode, firmwareVersion: '1.0.1' };
            mockPrisma.esp32Node.upsert.mockResolvedValueOnce(updatedNode);
            const dto = {
                nodeId: 'node-esp32-01',
                firmwareVersion: '1.0.1',
                ipAddress: '192.168.1.50',
                logicalSegment: 'VLAN-10-OPERACIONES',
            };
            const result = await service.register(dto);
            expect(result.firmwareVersion).toBe('1.0.1');
            expect(mockPrisma.esp32Node.upsert).toHaveBeenCalledTimes(1);
        });
    });
    describe('Consulta de Inventario y Detalle', () => {
        it('retorna la lista completa de sondas registradas', async () => {
            mockPrisma.esp32Node.findMany.mockResolvedValueOnce([sampleNode]);
            const nodes = await service.findAll();
            expect(nodes).toEqual([sampleNode]);
            expect(mockPrisma.esp32Node.findMany).toHaveBeenCalledWith({
                orderBy: { nodeId: 'asc' },
            });
        });
        it('retorna la sonda solicitada por su identificador único', async () => {
            mockPrisma.esp32Node.findUnique.mockResolvedValueOnce(sampleNode);
            const node = await service.findById('node-esp32-01');
            expect(node).toEqual(sampleNode);
            expect(mockPrisma.esp32Node.findUnique).toHaveBeenCalledWith({
                where: { nodeId: 'node-esp32-01' },
            });
        });
        it('lanza NotFoundException cuando la sonda no existe', async () => {
            mockPrisma.esp32Node.findUnique.mockResolvedValueOnce(null);
            await expect(service.findById('node-inexistente')).rejects.toThrow(NotFoundException);
        });
    });
    describe('Procesamiento de Heartbeats (NE-21 / NE-52)', () => {
        it('reactiva una sonda en estado INACTIVE al recibir un heartbeat válido', async () => {
            const inactiveNode = { ...sampleNode, status: NodeStatus.INACTIVE };
            mockPrisma.esp32Node.findUnique.mockResolvedValueOnce(inactiveNode);
            mockPrisma.esp32Node.update.mockResolvedValueOnce({ ...sampleNode, status: NodeStatus.ACTIVE });
            const topic = 'netguard/nodes/node-esp32-01/heartbeat';
            const payload = Buffer.from(JSON.stringify({ status: 'ACTIVE' }));
            await service.processHeartbeat(topic, new Uint8Array(payload));
            expect(mockPrisma.esp32Node.update).toHaveBeenCalledWith(expect.objectContaining({
                where: { nodeId: 'node-esp32-01' },
                data: expect.objectContaining({
                    status: NodeStatus.ACTIVE,
                    errorReason: null,
                }) as unknown,
            }) as unknown);
        });
        it('mantiene el estado EXECUTING durante la recepción periódica de heartbeats', async () => {
            const executingNode = { ...sampleNode, status: NodeStatus.EXECUTING };
            mockPrisma.esp32Node.findUnique.mockResolvedValueOnce(executingNode);
            mockPrisma.esp32Node.update.mockResolvedValueOnce(executingNode);
            const topic = 'netguard/nodes/node-esp32-01/heartbeat';
            const payload = Buffer.from(JSON.stringify({ status: 'EXECUTING' }));
            await service.processHeartbeat(topic, new Uint8Array(payload));
            expect(mockPrisma.esp32Node.update).toHaveBeenCalledWith(expect.objectContaining({
                where: { nodeId: 'node-esp32-01' },
                data: expect.objectContaining({
                    status: NodeStatus.EXECUTING,
                    errorReason: null,
                }) as unknown,
            }) as unknown);
        });
        it('transiciona a estado ERROR y persiste el motivo al recibir reporte de fallo', async () => {
            mockPrisma.esp32Node.findUnique.mockResolvedValueOnce(sampleNode);
            mockPrisma.esp32Node.update.mockResolvedValueOnce({
                ...sampleNode,
                status: NodeStatus.ERROR,
                errorReason: 'Fallo de socket TCP',
            });
            const topic = 'netguard/nodes/node-esp32-01/heartbeat';
            const payload = Buffer.from(JSON.stringify({ status: 'ERROR', errorReason: 'Fallo de socket TCP' }));
            await service.processHeartbeat(topic, new Uint8Array(payload));
            expect(mockPrisma.esp32Node.update).toHaveBeenCalledWith(expect.objectContaining({
                where: { nodeId: 'node-esp32-01' },
                data: expect.objectContaining({
                    status: NodeStatus.ERROR,
                    errorReason: 'Fallo de socket TCP',
                }) as unknown,
            }) as unknown);
        });
        it('ignora silenciosamente heartbeats de sondas no registradas en base de datos', async () => {
            mockPrisma.esp32Node.findUnique.mockResolvedValueOnce(null);
            const topic = 'netguard/nodes/node-desconocido/heartbeat';
            const payload = Buffer.from(JSON.stringify({ status: 'ACTIVE' }));
            await service.processHeartbeat(topic, new Uint8Array(payload));
            expect(mockPrisma.esp32Node.update).not.toHaveBeenCalled();
        });
    });
    describe('Detección de Caídas y Timeout (NE-52)', () => {
        it('transiciona sondas ACTIVE o EXECUTING a INACTIVE cuando superan el umbral', async () => {
            mockPrisma.esp32Node.updateMany.mockResolvedValueOnce({ count: 2 });
            const updatedCount = await service.checkInactiveNodes(15000);
            expect(updatedCount).toBe(2);
            expect(mockPrisma.esp32Node.updateMany).toHaveBeenCalledWith(expect.objectContaining({
                where: expect.objectContaining({
                    status: { in: [NodeStatus.ACTIVE, NodeStatus.EXECUTING] },
                    lastActivityAt: expect.any(Object) as unknown,
                }) as unknown,
                data: {
                    status: NodeStatus.INACTIVE,
                },
            }) as unknown);
        });
        it('utiliza el valor configurado en environment cuando no se provee argumento', async () => {
            mockPrisma.esp32Node.updateMany.mockResolvedValueOnce({ count: 0 });
            await service.checkInactiveNodes();
            expect(mockConfig.get).toHaveBeenCalledWith('NODE_HEARTBEAT_TIMEOUT_MS', { infer: true });
            expect(mockPrisma.esp32Node.updateMany).toHaveBeenCalledTimes(1);
        });
    });
    describe('Ciclo de Vida del Módulo', () => {
        it('suscribe al tópico wildcard de heartbeats durante onModuleInit', async () => {
            await service.onModuleInit();
            expect(mockSubscriber.subscribe).toHaveBeenCalledWith('netguard/nodes/+/heartbeat', expect.any(Function) as unknown);
        });
    });
});
