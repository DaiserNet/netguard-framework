import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Param,
  Post,
  Query,
  UnprocessableEntityException,
  UseGuards,
} from '@nestjs/common';
import { TestCasesService } from './test-cases.service';
import { CreateTestCaseDto } from './dto/create-test-case.dto';
import { ExecuteTestCaseDto } from './dto/execute-test-case.dto';
import { TestCaseQueryDto } from './dto/test-case-query.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { TargetMissingIpError, TestCaseNotFoundError } from './domain/test-case.errors';
import {
  AirGappedContainmentError,
  InvalidTopologyError,
  TopologyReferenceNotFoundError,
} from '../topology/domain/topology.errors';

@UseGuards(JwtAuthGuard)
@Controller('test-cases')
export class TestCasesController {
  constructor(private readonly testCasesService: TestCasesService) {}

  // ---------------------------------------------------------------------------
  // 1. CATÁLOGO DE PLANTILLAS DE AUDITORÍA (RESUELVE DEFICIENCIA 1)
  // ---------------------------------------------------------------------------
  @Get('catalog')
  getCatalog() {
    return this.testCasesService.getCatalog();
  }

  // ---------------------------------------------------------------------------
  // 2. CONSULTAS Y DETALLES DE CASOS DE AUDITORÍA
  // ---------------------------------------------------------------------------
  @Get()
  async listCases(@Query() query: TestCaseQueryDto) {
    return this.testCasesService.findAll(query);
  }

  @Get('executions/:executionId')
  async getExecution(@Param('executionId') executionId: string) {
    return this.testCasesService.findExecutionById(executionId);
  }

  @Get(':id')
  async getCaseById(@Param('id') id: string) {
    try {
      return await this.testCasesService.findById(id);
    } catch (error) {
      this.handleError(error);
    }
  }

  // ---------------------------------------------------------------------------
  // 3. CREACIÓN Y DESPACHO (PROTEGIDOS POR JWT - HU-007, HU-008, NE-32, NE-34)
  // ---------------------------------------------------------------------------
  @UseGuards(JwtAuthGuard)
  @Post()
  @HttpCode(HttpStatus.CREATED)
  async createCase(@Body() dto: CreateTestCaseDto) {
    try {
      return await this.testCasesService.createTestCase(dto);
    } catch (error) {
      this.handleError(error);
    }
  }

  @UseGuards(JwtAuthGuard)
  @Post(':id/execute')
  @HttpCode(HttpStatus.CREATED)
  async executeCase(@Param('id') id: string, @Body() dto: ExecuteTestCaseDto) {
    try {
      return await this.testCasesService.executeTestCase(id, dto);
    } catch (error) {
      this.handleError(error);
    }
  }

  private handleError(error: unknown): never {
    if (error instanceof TestCaseNotFoundError || error instanceof TopologyReferenceNotFoundError) {
      throw new NotFoundException(error.message);
    }
    if (error instanceof TargetMissingIpError || error instanceof AirGappedContainmentError) {
      throw new UnprocessableEntityException(error.message);
    }
    if (error instanceof InvalidTopologyError) {
      throw new BadRequestException(error.message);
    }
    throw error;
  }
}
