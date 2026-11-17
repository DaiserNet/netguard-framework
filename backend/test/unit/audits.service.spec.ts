import { NotFoundException } from '@nestjs/common';
import { AuditsService } from '../../src/modules/audits/audits.service';
import { Evaluation, ExecutionStatus, ExpectedResult, NodeType, TestVector } from '../../src/generated/prisma/client';
import type { PrismaService } from '../../src/shared/infrastructure/persistence/prisma.service';

describe('AuditsService (HU-016 / NE-41)', () => {
  let service: AuditsService;
  let mockPrisma: { testCase: { findMany: jest.Mock }; networkAsset: { findMany: jest.Mock }; auditEvidence: { findMany: jest.Mock }; testExecution: { findMany: jest.Mock; findUnique: jest.Mock } };

  const mockTestCase = {
    id: 'a0000001-0000-0000-0000-000000000001',
    auditId: 'AUDIT-CAMP-2026-01',
    sourceNodeId: 'esp32-lab-01',
    targetId: 'srv-web-01',
    protocol: 'TCP',
    port: 80,
    vector: TestVector.CONNECTIVITY,
    expectedResult: ExpectedResult.ALLOWED,
    createdAt: new Date('2026-10-31T00:00:00Z'),
    executions: [
      {
        executionId: 'e0000001-0000-0000-0000-000000000001',
        testCaseId: 'a0000001-0000-0000-0000-000000000001',
        nodeId: 'esp32-lab-01',
        status: ExecutionStatus.COMPLETED,
        evaluation: Evaluation.PASS,
        evaluatedAt: new Date('2026-10-31T00:01:00Z'),
        createdAt: new Date('2026-10-31T00:00:30Z'),
        auditEvidence: [{ durationMs: 45 }],
        telemetryEvents: [{ observedResult: ExpectedResult.ALLOWED }],
      },
    ],
  };

  const mockFailingTestCase = {
    id: 'a0000001-0000-0000-0000-000000000002',
    auditId: 'AUDIT-CAMP-2026-01',
    sourceNodeId: 'esp32-lab-01',
    targetId: 'srv-db-01',
    protocol: 'TCP',
    port: 5432,
    vector: TestVector.CONNECTIVITY,
    expectedResult: ExpectedResult.BLOCKED,
    createdAt: new Date('2026-10-31T00:00:00Z'),
    executions: [
      {
        executionId: 'e0000001-0000-0000-0000-000000000002',
        testCaseId: 'a0000001-0000-0000-0000-000000000002',
        nodeId: 'esp32-lab-01',
        status: ExecutionStatus.COMPLETED,
        evaluation: Evaluation.FAIL,
        evaluatedAt: new Date('2026-10-31T00:02:00Z'),
        createdAt: new Date('2026-10-31T00:01:30Z'),
        auditEvidence: [{ durationMs: 12 }],
        telemetryEvents: [{ observedResult: ExpectedResult.ALLOWED }],
      },
    ],
  };

  const mockAsset = {
    id: 'srv-web-01',
    name: 'Servidor Web Nginx',
    ip: '192.168.10.50',
    segmentId: 'laboratorio-b',
  };

  beforeEach(() => {
    mockPrisma = {
      testCase: {
        findMany: jest.fn(),
      },
      networkAsset: {
        findMany: jest.fn(),
      },
      auditEvidence: {
        findMany: jest.fn(),
      },
      testExecution: {
        findMany: jest.fn(),
        findUnique: jest.fn(),
      },
    };

    service = new AuditsService(mockPrisma as unknown as PrismaService);
  });

  describe('findAll', () => {
    it('retorna arreglo vacío si no existen casos de prueba', async () => {
      mockPrisma.testCase.findMany.mockResolvedValue([]);
      const result = await service.findAll();
      expect(result).toEqual([]);
    });

    it('consolida métricas de campaña, cálculo de tasa de cumplimiento y status NON_COMPLIANT', async () => {
      mockPrisma.testCase.findMany.mockResolvedValue([mockTestCase, mockFailingTestCase]);

      const result = await service.findAll();

      expect(result).toHaveLength(1);
      const camp = result[0];
      expect(camp.auditId).toBe('AUDIT-CAMP-2026-01');
      expect(camp.totalCases).toBe(2);
      expect(camp.totalExecutions).toBe(2);
      expect(camp.summary.pass).toBe(1);
      expect(camp.summary.fail).toBe(1);
      expect(camp.complianceRate).toBe(50.0);
      expect(camp.status).toBe('NON_COMPLIANT');
      expect(camp.sourceNodes).toEqual(['esp32-lab-01']);
    });
  });

  describe('findByAuditId', () => {
    it('lanza NotFoundException si la campaña no existe', async () => {
      mockPrisma.testCase.findMany.mockResolvedValue([]);
      await expect(service.findByAuditId('AUDIT-INEXISTENTE')).rejects.toThrow(NotFoundException);
    });

    it('devuelve detalle completo de auditoría, métricas RTT y hallazgos estructurados', async () => {
      mockPrisma.testCase.findMany.mockResolvedValue([mockTestCase, mockFailingTestCase]);
      mockPrisma.networkAsset.findMany.mockResolvedValue([
        mockAsset,
        { id: 'srv-db-01', name: 'PostgreSQL DB', ip: '192.168.10.60' },
      ]);

      const detail = await service.findByAuditId('AUDIT-CAMP-2026-01');

      expect(detail.campaign.auditId).toBe('AUDIT-CAMP-2026-01');
      expect(detail.metrics.averageRttMs).toBe(29); // (45 + 12) / 2
      expect(detail.metrics.minRttMs).toBe(12);
      expect(detail.metrics.maxRttMs).toBe(45);

      expect(detail.findings).toHaveLength(2);
      const criticalFinding = detail.findings.find((f) => f.severity === 'CRITICAL');
      expect(criticalFinding).toBeDefined();
      expect(criticalFinding?.title).toContain('Puerto Crítico Expuesto Indebidamente');
      expect(criticalFinding?.recommendation).toContain('filtro ACL');

      const passFinding = detail.findings.find((f) => f.severity === 'INFO');
      expect(passFinding).toBeDefined();
      expect(passFinding?.verdict).toBe('PASS');
    });
  });

  describe('generateReport', () => {
    it('genera reporte ejecutivo con calificación de postura, matriz por activo y hash SHA-256 inmutable', async () => {
      mockPrisma.testCase.findMany.mockResolvedValue([mockTestCase]);
      mockPrisma.networkAsset.findMany.mockResolvedValue([mockAsset]);
      mockPrisma.auditEvidence.findMany.mockResolvedValue([
        {
          telemetryId: 't0000001-0000-0000-0000-000000000001',
          executionId: 'e0000001-0000-0000-0000-000000000001',
          testCaseId: 'a0000001-0000-0000-0000-000000000001',
          protocol: 'TCP',
          port: 80,
          expectedResult: ExpectedResult.ALLOWED,
          durationMs: 45,
        },
      ]);

      const report = await service.generateReport('AUDIT-CAMP-2026-01');

      expect(report.metadata.auditId).toBe('AUDIT-CAMP-2026-01');
      expect(report.executiveSummary.compliancePercentage).toBe(100.0);
      expect(report.executiveSummary.postureGrade).toContain('A (Excelente');
      expect(report.executiveSummary.overallVerdict).toBe('COMPLIANT');
      expect(report.executiveSummary.riskLevel).toBe('LOW');

      expect(report.targetMatrix).toHaveLength(1);
      expect(report.targetMatrix[0].complianceRate).toBe(100.0);

      expect(report.immutableEvidenceHash).toHaveLength(64); // SHA-256 hex string
      expect(report.recommendations).toHaveLength(1);
      expect(report.recommendations[0]).toContain('Mantener la postura actual');
    });
  });

  describe('getHistory', () => {
    it('consulta el historial cronológico de ejecuciones', async () => {
      mockPrisma.testExecution.findMany.mockResolvedValue([
        { executionId: 'e1', createdAt: new Date() },
      ]);

      const history = await service.getHistory('AUDIT-CAMP-2026-01');
      expect(history).toHaveLength(1);
      expect(mockPrisma.testExecution.findMany).toHaveBeenCalledWith(
        (expect.objectContaining({
          where: { testCase: { auditId: 'AUDIT-CAMP-2026-01' } },
          orderBy: { createdAt: 'desc' },
          take: 50,
        }) as unknown),
      );
    });

    it('aplica filtros multicriterio (nodeType, nodeId, vector, verdict, status) y expone downloadUrl PCAP', async () => {
      const pcapId = '11111111-1111-4111-8111-111111111111';
      mockPrisma.testExecution.findMany.mockResolvedValue([
        {
          executionId: 'f5fb065f-0005-8998-fe9f-f953b9a901ff',
          testCaseId: 'tc-edge-pcap',
          nodeId: 'opi-edge-01',
          status: ExecutionStatus.COMPLETED,
          evaluation: Evaluation.PASS,
          evaluatedAt: new Date('2026-11-16T10:00:05.000Z'),
          createdAt: new Date('2026-11-16T10:00:00.000Z'),
          testCase: {
            id: 'tc-edge-pcap',
            auditId: 'AUDIT-EDGE-PCAP',
            sourceNodeId: 'opi-edge-01',
            targetId: 'asset-srv-debian',
            protocol: 'TCP',
            port: 8080,
            vector: TestVector.CONNECTIVITY,
            expectedResult: ExpectedResult.ALLOWED,
          },
          node: {
            nodeId: 'opi-edge-01',
            nodeType: NodeType.ORANGE_PI,
            architecture: 'arm64',
            capabilities: ['TCP_CONNECT', 'PCAP'],
            status: 'ACTIVE',
            logicalSegment: 'seg-lan-users',
          },
          telemetryEvents: [
            {
              id: 99,
              observedResult: ExpectedResult.ALLOWED,
              durationMs: 180,
              timestamp: new Date('2026-11-16T10:00:04.000Z'),
              details: {
                vector: 'PCAP',
                metrics: {
                  pcapEvidence: {
                    pcapSha256: 'a'.repeat(64),
                    pcapSizeBytes: 128,
                  },
                },
              },
            },
          ],
          auditEvidence: [{ durationMs: 180, expectedResult: ExpectedResult.ALLOWED }],
          pcapEvidences: [
            {
              id: pcapId,
              fileName: 'f5fb065f-0005-8998-fe9f-f953b9a901ff.pcap',
              fileSizeBytes: 128,
              sha256Hash: 'a'.repeat(64),
              status: 'VERIFIED',
              mimeType: 'application/vnd.tcpdump.pcap',
              createdAt: new Date('2026-11-16T10:00:03.000Z'),
            },
          ],
        },
      ]);

      const history = await service.getHistory({
        nodeType: NodeType.ORANGE_PI,
        nodeId: 'opi-edge-01',
        vector: 'PCAP',
        verdict: Evaluation.PASS,
        status: 'COMPLETED',
        limit: 25,
      });

      expect(mockPrisma.testExecution.findMany).toHaveBeenCalledWith(
        (expect.objectContaining({
          where: {
            nodeId: 'opi-edge-01',
            node: { nodeType: NodeType.ORANGE_PI },
            status: ExecutionStatus.COMPLETED,
            evaluation: Evaluation.PASS,
          },
          take: 200,
        }) as unknown),
      );

      expect(history).toHaveLength(1);
      expect(history[0].vector).toBe('PCAP');
      expect(history[0].verdict).toBe(Evaluation.PASS);
      expect(history[0].nodeMetadata).toEqual(
        expect.objectContaining({
          nodeId: 'opi-edge-01',
          nodeType: NodeType.ORANGE_PI,
          architecture: 'arm64',
        }),
      );
      expect(history[0].pcapEvidences).toHaveLength(1);
      expect(history[0].pcapEvidences[0].downloadUrl).toBe(
        `/api/v1/evidence/pcap/${pcapId}/download`,
      );
    });
  });

  describe('findAll y findExecutionById con trazabilidad NG-Edge (BE-08)', () => {
    it('findAll filtra campanas por nodeType, vector y verdict e incluye pcapEvidenceCount', async () => {
      mockPrisma.testCase.findMany.mockResolvedValue([
        {
          id: 'tc-edge-1',
          auditId: 'AUDIT-EDGE-2026',
          sourceNodeId: 'opi-edge-01',
          targetId: 'asset-srv-debian',
          protocol: 'TCP',
          port: 8080,
          vector: TestVector.CONNECTIVITY,
          expectedResult: ExpectedResult.ALLOWED,
          createdAt: new Date('2026-11-16T10:00:00.000Z'),
          executions: [
            {
              executionId: 'f5fb065f-0005-8998-fe9f-f953b9a901ff',
              testCaseId: 'tc-edge-1',
              nodeId: 'opi-edge-01',
              status: ExecutionStatus.COMPLETED,
              evaluation: Evaluation.PASS,
              evaluatedAt: new Date('2026-11-16T10:00:05.000Z'),
              createdAt: new Date('2026-11-16T10:00:00.000Z'),
              node: {
                nodeId: 'opi-edge-01',
                nodeType: NodeType.ORANGE_PI,
                architecture: 'arm64',
                capabilities: ['TCP_CONNECT', 'PCAP'],
                status: 'ACTIVE',
                logicalSegment: 'seg-lan-users',
              },
              telemetryEvents: [
                {
                  id: 1,
                  observedResult: ExpectedResult.ALLOWED,
                  details: { vector: 'PCAP' },
                },
              ],
              pcapEvidences: [
                {
                  id: '22222222-2222-4222-8222-222222222222',
                  fileName: 'capture.pcap',
                  fileSizeBytes: 94,
                  sha256Hash: 'b'.repeat(64),
                  status: 'VERIFIED',
                  mimeType: 'application/vnd.tcpdump.pcap',
                  createdAt: new Date('2026-11-16T10:00:03.000Z'),
                },
              ],
            },
          ],
        },
        mockTestCase,
      ]);

      const summaries = await service.findAll({
        nodeType: NodeType.ORANGE_PI,
        vector: 'PCAP',
        verdict: Evaluation.PASS,
      });

      expect(summaries).toHaveLength(1);
      expect(summaries[0].auditId).toBe('AUDIT-EDGE-2026');
      expect(summaries[0].nodeTypes).toContain(NodeType.ORANGE_PI);
      expect(summaries[0].vectors).toContain('PCAP');
      expect(summaries[0].pcapEvidenceCount).toBe(1);
    });

    it('findExecutionById devuelve detalle enriquecido con metadatos de sonda y referencias PCAP', async () => {
      const pcapId = '33333333-3333-4333-8333-333333333333';
      mockPrisma.testExecution.findUnique.mockResolvedValue({
        executionId: 'f5fb065f-0005-8998-fe9f-f953b9a901ff',
        testCaseId: 'tc-edge-1',
        nodeId: 'opi-edge-01',
        status: ExecutionStatus.COMPLETED,
        evaluation: Evaluation.PASS,
        evaluatedAt: new Date('2026-11-16T10:00:05.000Z'),
        createdAt: new Date('2026-11-16T10:00:00.000Z'),
        testCase: {
          id: 'tc-edge-1',
          auditId: 'AUDIT-EDGE-2026',
          sourceNodeId: 'opi-edge-01',
          targetId: 'asset-srv-debian',
          protocol: 'TCP',
          port: 8080,
          vector: TestVector.CONNECTIVITY,
          expectedResult: ExpectedResult.ALLOWED,
        },
        node: {
          nodeId: 'opi-edge-01',
          nodeType: NodeType.ORANGE_PI,
          architecture: 'arm64',
          capabilities: ['PCAP'],
          status: 'ACTIVE',
          logicalSegment: 'seg-lan-users',
        },
        telemetryEvents: [],
        auditEvidence: [{ durationMs: 90, expectedResult: ExpectedResult.ALLOWED }],
        pcapEvidences: [
          {
            id: pcapId,
            fileName: 'evidence.pcap',
            fileSizeBytes: 256,
            sha256Hash: 'c'.repeat(64),
            status: 'VERIFIED',
            mimeType: 'application/vnd.tcpdump.pcap',
            createdAt: new Date('2026-11-16T10:00:02.000Z'),
          },
        ],
      });

      const detail = await service.findExecutionById('f5fb065f-0005-8998-fe9f-f953b9a901ff');
      expect(detail.executionId).toBe('f5fb065f-0005-8998-fe9f-f953b9a901ff');
      expect(detail.nodeMetadata?.nodeType).toBe(NodeType.ORANGE_PI);
      expect(detail.pcapEvidences).toHaveLength(1);
      expect(detail.pcapEvidences[0].downloadUrl).toBe(`/api/v1/evidence/pcap/${pcapId}/download`);
    });

    it('findExecutionById lanza NotFoundException cuando no existe la ejecucion', async () => {
      mockPrisma.testExecution.findUnique.mockResolvedValue(null);
      await expect(service.findExecutionById('00000000-0000-0000-0000-000000000000')).rejects.toThrow(
        NotFoundException,
      );
    });
  });
});
