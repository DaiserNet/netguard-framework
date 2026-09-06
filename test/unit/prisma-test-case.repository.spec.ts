import { PrismaTestCaseRepository } from '../../src/modules/test-cases/infrastructure/persistence/prisma-test-case.repository';
import { TestCase } from '../../src/modules/test-cases/domain/entities/test-case';
import { ExpectedResult } from '../../src/modules/test-cases/domain/enums/expected-result';
import { TestVector } from '../../src/modules/test-cases/domain/enums/test-vector';
import type { PrismaService } from '../../src/shared/infrastructure/persistence/prisma.service';
import type { TestCase as PrismaTestCase } from '../../src/generated/prisma/client';

describe('PrismaTestCaseRepository', () => {
  const now = new Date('2026-09-06T10:00:00Z');
  const domainTestCase = new TestCase({
    id: '47d79b29-e85d-4f7f-a63e-f1b9b1d9df30',
    auditId: 'AUD-001',
    sourceNodeId: 'ESP32-01',
    targetId: 'TARGET-01',
    protocol: 'TCP',
    port: 443,
    vector: TestVector.CONNECTIVITY,
    expectedResult: ExpectedResult.BLOCKED,
    createdAt: now,
  });

  const prismaRow: PrismaTestCase = {
    id: '47d79b29-e85d-4f7f-a63e-f1b9b1d9df30',
    auditId: 'AUD-001',
    sourceNodeId: 'ESP32-01',
    targetId: 'TARGET-01',
    protocol: 'TCP',
    port: 443,
    vector: 'CONNECTIVITY',
    expectedResult: 'BLOCKED',
    createdAt: now,
  };

  let createMock: jest.Mock<Promise<PrismaTestCase>, [{ data: Record<string, unknown> }]>;
  let findUniqueMock: jest.Mock<Promise<PrismaTestCase | null>, [{ where: { id: string } }]>;
  let findManyMock: jest.Mock<Promise<PrismaTestCase[]>, [{ where: { auditId: string }; orderBy: { createdAt: 'desc' } }]>;
  let repository: PrismaTestCaseRepository;

  beforeEach(() => {
    createMock = jest.fn<Promise<PrismaTestCase>, [{ data: Record<string, unknown> }]>();
    findUniqueMock = jest.fn<Promise<PrismaTestCase | null>, [{ where: { id: string } }]>();
    findManyMock = jest.fn<Promise<PrismaTestCase[]>, [{ where: { auditId: string }; orderBy: { createdAt: 'desc' } }]>();

    const prismaMock = {
      testCase: {
        create: createMock,
        findUnique: findUniqueMock,
        findMany: findManyMock,
      },
    } as unknown as PrismaService;

    repository = new PrismaTestCaseRepository(prismaMock);
  });

  it('translates domain entity to Prisma create input and maps back to domain', async () => {
    createMock.mockResolvedValue(prismaRow);

    const result = await repository.create(domainTestCase);

    expect(createMock.mock.calls[0]?.[0]).toEqual({
      data: {
        id: domainTestCase.id,
        auditId: domainTestCase.auditId,
        sourceNodeId: domainTestCase.sourceNodeId,
        targetId: domainTestCase.targetId,
        protocol: domainTestCase.protocol,
        port: domainTestCase.port,
        vector: domainTestCase.vector,
        expectedResult: domainTestCase.expectedResult,
        createdAt: domainTestCase.createdAt,
      },
    });
    expect(result).toBeInstanceOf(TestCase);
    expect(result.id).toBe(domainTestCase.id);
    expect(result.vector).toBe(TestVector.CONNECTIVITY);
    expect(result.expectedResult).toBe(ExpectedResult.BLOCKED);
  });

  it('finds test case by id and maps to domain entity', async () => {
    findUniqueMock.mockResolvedValue(prismaRow);

    const result = await repository.findById(domainTestCase.id);

    expect(findUniqueMock.mock.calls[0]?.[0]).toEqual({
      where: { id: domainTestCase.id },
    });
    expect(result).toBeInstanceOf(TestCase);
    expect(result?.id).toBe(domainTestCase.id);
  });

  it('returns null when test case id does not exist in database', async () => {
    findUniqueMock.mockResolvedValue(null);

    const result = await repository.findById('non-existent');

    expect(result).toBeNull();
  });

  it('finds test cases by auditId ordered by createdAt desc', async () => {
    findManyMock.mockResolvedValue([prismaRow]);

    const result = await repository.findByAuditId('AUD-001');

    expect(findManyMock.mock.calls[0]?.[0]).toEqual({
      where: { auditId: 'AUD-001' },
      orderBy: { createdAt: 'desc' },
    });
    expect(result).toHaveLength(1);
    expect(result[0]).toBeInstanceOf(TestCase);
  });
});
