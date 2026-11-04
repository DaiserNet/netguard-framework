import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Param,
  Post,
  UnprocessableEntityException,
  UseGuards,
} from '@nestjs/common';
import { TopologyService } from './topology.service';
import { CreateSegmentDto } from './dto/create-segment.dto';
import { CreateAssetDto } from './dto/create-asset.dto';
import { CreateEdgeDto } from './dto/create-edge.dto';
import type { TopologyGraphResponse, TopologyEdgeResponse } from './dto/topology-graph.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import {
  AirGappedContainmentError,
  DuplicateTopologyError,
  InvalidTopologyError,
  TopologyReferenceNotFoundError,
} from './domain/topology.errors';

@UseGuards(JwtAuthGuard)
@Controller('topology')
export class TopologyController {
  constructor(private readonly topologyService: TopologyService) {}

  @Get()
  async getGraph(): Promise<TopologyGraphResponse> {
    return this.topologyService.getTopologyGraph();
  }

  @Get('segments')
  async listSegments() {
    return this.topologyService.findAllSegments();
  }

  @UseGuards(JwtAuthGuard)
  @Post('segments')
  @HttpCode(HttpStatus.CREATED)
  async createSegment(@Body() dto: CreateSegmentDto) {
    try {
      return await this.topologyService.createSegment(dto);
    } catch (error) {
      this.handleError(error);
    }
  }

  @Get('assets')
  async listAssets() {
    return this.topologyService.findAllAssets();
  }

  @Get('assets/:id')
  async getAsset(@Param('id') id: string) {
    const asset = await this.topologyService.findAssetById(id);
    if (!asset) {
      throw new NotFoundException(`Activo de red '${id}' no encontrado`);
    }
    return asset;
  }

  @UseGuards(JwtAuthGuard)
  @Post('assets')
  @HttpCode(HttpStatus.CREATED)
  async createAsset(@Body() dto: CreateAssetDto) {
    try {
      return await this.topologyService.createAsset(dto);
    } catch (error) {
      this.handleError(error);
    }
  }

  @UseGuards(JwtAuthGuard)
  @Post('edges')
  @HttpCode(HttpStatus.CREATED)
  async createEdge(@Body() dto: CreateEdgeDto): Promise<TopologyEdgeResponse> {
    try {
      return await this.topologyService.createEdge(dto);
    } catch (error) {
      this.handleError(error);
    }
  }

  private handleError(error: unknown): never {
    if (error instanceof InvalidTopologyError) {
      throw new BadRequestException(error.message);
    }
    if (error instanceof TopologyReferenceNotFoundError) {
      throw new NotFoundException(error.message);
    }
    if (error instanceof AirGappedContainmentError) {
      throw new UnprocessableEntityException(error.message);
    }
    if (error instanceof DuplicateTopologyError) {
      throw new ConflictException(error.message);
    }
    throw error;
  }
}
