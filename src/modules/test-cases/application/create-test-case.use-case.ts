import { randomUUID } from 'node:crypto';
import { TestCase } from '../domain/entities/test-case';
import {
  AuditNotFoundError,
  NodeNotFoundError,
  TargetNotFoundError,
} from '../domain/errors/test-case.errors';
import { validateTestCaseInput } from '../domain/test-case-validation';
import type { CreateTestCaseCommand } from './commands/create-test-case.command';
import type { AuditLookupPort } from './ports/audit-lookup.port';
import type { NodeLookupPort } from './ports/node-lookup.port';
import type { TargetLookupPort } from './ports/target-lookup.port';
import type { TestCaseRepository } from './ports/test-case.repository';

export class CreateTestCaseUseCase {
  constructor(
    private readonly repository: TestCaseRepository,
    private readonly nodeLookup: NodeLookupPort,
    private readonly targetLookup: TargetLookupPort,
    private readonly auditLookup: AuditLookupPort,
  ) {}

  async execute(command: CreateTestCaseCommand): Promise<TestCase> {
    const validated = validateTestCaseInput(command);

    const nodeExists = await this.nodeLookup.existsById(validated.sourceNodeId);
    if (!nodeExists) {
      throw new NodeNotFoundError(validated.sourceNodeId);
    }

    const targetExists = await this.targetLookup.existsById(validated.targetId);
    if (!targetExists) {
      throw new TargetNotFoundError(validated.targetId);
    }

    const auditExists = await this.auditLookup.existsById(validated.auditId);
    if (!auditExists) {
      throw new AuditNotFoundError(validated.auditId);
    }

    const testCase = new TestCase({
      id: randomUUID(),
      auditId: validated.auditId,
      sourceNodeId: validated.sourceNodeId,
      targetId: validated.targetId,
      protocol: validated.protocol,
      port: validated.port,
      vector: validated.vector,
      expectedResult: validated.expectedResult,
      createdAt: new Date(),
    });

    return this.repository.create(testCase);
  }
}
