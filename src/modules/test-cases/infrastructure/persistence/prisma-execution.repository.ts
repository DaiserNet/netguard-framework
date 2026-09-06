import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../../../shared/infrastructure/persistence/prisma.service';
import { NodeStatus } from '../../../nodes/domain/node-status';
import type { ExecutionRepository } from '../../application/ports/execution.repository';
import { ExecutionConflictError, ExecutionStatus, type TestExecution } from '../../domain/test-execution';

@Injectable()
export class PrismaExecutionRepository implements ExecutionRepository {
  private readonly logger = new Logger(PrismaExecutionRepository.name);

  constructor(private readonly prisma: PrismaService) {}

  async findById(executionId: string): Promise<TestExecution | null> {
    return this.prisma.testExecution.findUnique({ where: { executionId } });
  }

  async reserve(execution: TestExecution): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const claim = await tx.esp32Node.updateMany({
        where: { nodeId: execution.nodeId, status: NodeStatus.ACTIVE },
        data: { status: NodeStatus.EXECUTING, errorReason: null },
      });
      if (claim.count !== 1) {
        throw new ExecutionConflictError('Node is no longer ACTIVE');
      }
      await tx.testExecution.create({ data: execution });
    });
    this.logger.log('Execution reserved: ' + execution.executionId + ' node=' + execution.nodeId);
  }

  async markSent(executionId: string, sentAt: Date): Promise<TestExecution> {
    const execution = await this.prisma.testExecution.update({
      where: { executionId, status: ExecutionStatus.PENDING },
      data: { status: ExecutionStatus.SENT, sentAt, updatedAt: sentAt },
    });
    this.logger.log('Execution SENT: ' + executionId);
    return execution;
  }

  async markError(executionId: string, errorCode: string, updatedAt: Date): Promise<void> {
    await this.prisma.testExecution.update({
      where: { executionId, status: ExecutionStatus.PENDING },
      data: { status: ExecutionStatus.ERROR, errorCode, updatedAt },
    });
    this.logger.warn('Execution ERROR: ' + executionId);
  }
}
