import {
  BadRequestException, Body, ConflictException, Controller, Header,
  HttpCode, HttpStatus, NotFoundException, Param, ParseUUIDPipe, Post,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ExecuteTestCaseUseCase } from '../../application/execute-test-case.use-case';
import { InvalidTestCaseError, NodeNotFoundError, TestCaseNotFoundError } from '../../domain/errors/test-case.errors';
import { ExecutionConflictError, ExecutionDispatchError } from '../../domain/test-execution';
import { ExecuteTestCaseDto } from './dto/execute-test-case.dto';
import { toTestExecutionResponse, type TestExecutionResponse } from './dto/test-execution.response';

@Controller('test-cases')
export class TestExecutionsController {
  constructor(private readonly executeTestCase: ExecuteTestCaseUseCase) {}

  @Post(':id/execute')
  @HttpCode(HttpStatus.CREATED)
  @Header('Cache-Control', 'no-store')
  async execute(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() input: ExecuteTestCaseDto,
  ): Promise<TestExecutionResponse> {
    try {
      return toTestExecutionResponse(await this.executeTestCase.execute(id, input.nodeId));
    } catch (error) {
      if (error instanceof TestCaseNotFoundError || error instanceof NodeNotFoundError) {
        throw new NotFoundException(error.message);
      }
      if (error instanceof InvalidTestCaseError) throw new BadRequestException(error.message);
      if (error instanceof ExecutionConflictError) throw new ConflictException(error.message);
      if (error instanceof ExecutionDispatchError) {
        throw new ServiceUnavailableException({
          statusCode: HttpStatus.SERVICE_UNAVAILABLE,
          message: error.message,
          executionId: error.executionId,
        });
      }
      throw error;
    }
  }
}
