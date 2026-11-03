import { NotFoundException } from '@nestjs/common';
import { AuditsService } from '../../src/modules/audits/audits.service';
import { Evaluation, ExecutionStatus, ExpectedResult, TestVector } from '../../src/generated/prisma/client';
import type { PrismaService } from '../../src/shared/infrastructure/persistence/prisma.service';

describe('AuditsService (HU-016 / NE-41)', () => {
  let service: AuditsService;
  let mockPrisma: { testCase: { findMany: jest.Mock }; networkAsset: { findMany: jest.Mock }; auditEvidence: { findMany: jest.Mock }; testExecution: { findMany: jest.Mock } };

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
  });
});
