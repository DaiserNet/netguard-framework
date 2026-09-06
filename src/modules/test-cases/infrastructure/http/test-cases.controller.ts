import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Inject,
  NotFoundException,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { CreateTestCaseUseCase } from '../../application/create-test-case.use-case';
import { GetTestCaseUseCase } from '../../application/get-test-case.use-case';
import {
  AuditNotFoundError,
  InvalidTestCaseError,
  NodeNotFoundError,
  TargetNotFoundError,
  TestCaseNotFoundError,
} from '../../domain/errors/test-case.errors';
import { TEST_CASE_REPOSITORY, type TestCaseRepository } from '../../application/ports/test-case.repository';
import { CreateTestCaseDto } from './dto/create-test-case.dto';
import { toTestCaseResponse, type TestCaseResponse } from './dto/test-case.response';

@Controller('test-cases')
export class TestCasesController {
  constructor(
    private readonly createTestCase: CreateTestCaseUseCase,
    private readonly getTestCase: GetTestCaseUseCase,
    @Inject(TEST_CASE_REPOSITORY)
    private readonly repository: TestCaseRepository,
  ) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @Header('Cache-Control', 'no-store')
  async create(@Body() input: CreateTestCaseDto): Promise<TestCaseResponse> {
    try {
      const created = await this.createTestCase.execute(input.toCommand());
      return toTestCaseResponse(created);
    } catch (error) {
      if (error instanceof InvalidTestCaseError) {
        throw new BadRequestException(error.message);
      }
      if (
        error instanceof NodeNotFoundError ||
        error instanceof TargetNotFoundError ||
        error instanceof AuditNotFoundError
      ) {
        throw new NotFoundException(error.message);
      }
      throw error;
    }
  }

  @Get(':id')
  @Header('Cache-Control', 'no-store')
  async findById(@Param('id') id: string): Promise<TestCaseResponse> {
    try {
      const testCase = await this.getTestCase.execute(id);
      return toTestCaseResponse(testCase);
    } catch (error) {
      if (error instanceof TestCaseNotFoundError) {
        throw new NotFoundException(error.message);
      }
      throw error;
    }
  }

  @Get()
  @Header('Cache-Control', 'no-store')
  async list(@Query('auditId') auditId?: string): Promise<TestCaseResponse[]> {
    if (auditId) {
      const records = await this.repository.findByAuditId(auditId);
      return records.map(toTestCaseResponse);
    }
    return [];
  }
}
