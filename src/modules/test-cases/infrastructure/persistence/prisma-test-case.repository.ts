import { Injectable } from '@nestjs/common';
import type { TestCaseRepository } from '../../application/ports/test-case.repository';
import { TestCase } from '../../domain/entities/test-case';
import { ExpectedResult } from '../../domain/enums/expected-result';
import { TestVector } from '../../domain/enums/test-vector';
import { PrismaService } from '../../../../shared/infrastructure/persistence/prisma.service';
import type { TestCase as PrismaTestCase } from '../../../../generated/prisma/client';

@Injectable()
export class PrismaTestCaseRepository implements TestCaseRepository {
  constructor(private readonly prisma: PrismaService) {}

  async create(testCase: TestCase): Promise<TestCase> {
    const created = await this.prisma.testCase.create({
      data: {
        id: testCase.id,
        auditId: testCase.auditId,
        sourceNodeId: testCase.sourceNodeId,
        targetId: testCase.targetId,
        protocol: testCase.protocol,
        port: testCase.port,
        vector: testCase.vector,
        expectedResult: testCase.expectedResult,
        createdAt: testCase.createdAt,
      },
    });

    return this.toDomain(created);
  }

  async findById(id: string): Promise<TestCase | null> {
    const record = await this.prisma.testCase.findUnique({
      where: { id },
    });

    return record ? this.toDomain(record) : null;
  }

  async findByAuditId(auditId: string): Promise<TestCase[]> {
    const records = await this.prisma.testCase.findMany({
      where: { auditId },
      orderBy: { createdAt: 'desc' },
    });

    return records.map((record) => this.toDomain(record));
  }

  private toDomain(record: PrismaTestCase): TestCase {
    return new TestCase({
      id: record.id,
      auditId: record.auditId,
      sourceNodeId: record.sourceNodeId,
      targetId: record.targetId,
      protocol: record.protocol,
      port: record.port,
      vector: record.vector as TestVector,
      expectedResult: record.expectedResult as ExpectedResult,
      createdAt: record.createdAt,
    });
  }
}
