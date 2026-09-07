import { Injectable } from '@nestjs/common';
import { Prisma } from '../../../../generated/prisma/client';
import { PrismaService } from '../../../../shared/infrastructure/persistence/prisma.service';
import type { AuditHistoryPage, AuditHistoryRepository } from '../../application/ports/audit-history.repository';
import type { AuditHistoryQuery } from '../../application/queries/audit-history.query';

interface HistoryRow {
  total: bigint;
  auditId: string | null;
  createdAt: Date | null;
  nodeIds: string[] | null;
  testCaseCount: bigint | null;
  executionCount: bigint | null;
  passCount: bigint | null;
  failCount: bigint | null;
  errorCount: bigint | null;
}

@Injectable()
export class PrismaAuditHistoryRepository implements AuditHistoryRepository {
  constructor(private readonly prisma: PrismaService) {}
  async list(query: AuditHistoryQuery): Promise<AuditHistoryPage> {
    // No Audit table exists. Parameterized SQL through Prisma keeps grouped-date filtering,
    // total, pagination and summaries in one statement/snapshot without loading executions.
    const rows = await this.prisma.$queryRaw<HistoryRow[]>(Prisma.sql`
      WITH audit_dates AS (
        SELECT audit_id, MIN(created_at) AS created_at FROM test_cases GROUP BY audit_id
      ), eligible AS (
        SELECT a.audit_id, a.created_at FROM audit_dates a
        WHERE TRUE
        ${query.from ? Prisma.sql`AND a.created_at >= ${query.from}` : Prisma.empty}
        ${query.to ? Prisma.sql`AND a.created_at <= ${query.to}` : Prisma.empty}
        ${query.nodeId ? Prisma.sql`AND EXISTS (
          SELECT 1 FROM test_cases n WHERE n.audit_id = a.audit_id AND n.source_node_id = ${query.nodeId}
        )` : Prisma.empty}
        ${query.evaluation ? Prisma.sql`AND EXISTS (
          SELECT 1 FROM test_cases c JOIN test_executions e ON e.test_case_id = c.id
          WHERE c.audit_id = a.audit_id AND e.evaluation = ${query.evaluation}::"Evaluation"
        )` : Prisma.empty}
      ), page AS (
        SELECT audit_id, created_at FROM eligible ORDER BY created_at DESC, audit_id ASC
        LIMIT ${query.pageSize} OFFSET ${(query.page - 1) * query.pageSize}
      ), summaries AS (
        SELECT p.audit_id, p.created_at,
          ARRAY_AGG(DISTINCT c.source_node_id ORDER BY c.source_node_id) AS node_ids,
          COUNT(DISTINCT c.id) AS test_case_count, COUNT(e.execution_id) AS execution_count,
          COUNT(e.execution_id) FILTER (WHERE e.evaluation = 'PASS') AS pass_count,
          COUNT(e.execution_id) FILTER (WHERE e.evaluation = 'FAIL') AS fail_count,
          COUNT(e.execution_id) FILTER (WHERE e.evaluation = 'ERROR') AS error_count
        FROM page p JOIN test_cases c ON c.audit_id = p.audit_id
        LEFT JOIN test_executions e ON e.test_case_id = c.id
        GROUP BY p.audit_id, p.created_at
      )
      SELECT totals.total, s.audit_id AS "auditId", s.created_at AS "createdAt",
        s.node_ids AS "nodeIds", s.test_case_count AS "testCaseCount", s.execution_count AS "executionCount",
        s.pass_count AS "passCount", s.fail_count AS "failCount", s.error_count AS "errorCount"
      FROM (SELECT COUNT(*) AS total FROM eligible) totals LEFT JOIN summaries s ON TRUE
      ORDER BY s.created_at DESC, s.audit_id ASC
    `);
    return { items: rows.flatMap(row => row.auditId === null || row.createdAt === null ? [] : [{
      auditId: row.auditId, createdAt: row.createdAt, nodeIds: row.nodeIds ?? [],
      testCaseCount: Number(row.testCaseCount), executionCount: Number(row.executionCount),
      results: { PASS: Number(row.passCount), FAIL: Number(row.failCount), ERROR: Number(row.errorCount) },
    }]), total: Number(rows[0]?.total ?? 0n), page: query.page, pageSize: query.pageSize };
  }
}
