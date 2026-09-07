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
  Optional,
  Param,
  Post,
} from '@nestjs/common';
import { RegisterNodeUseCase } from '../../application/register-node.use-case';
import { InvalidNodeRegistrationError } from '../../domain/node-registration';
import { RegisterNodeDto } from './dto/register-node.dto';
import type { RegisteredNodeResponse } from './dto/registered-node.response';
import type { NodeDetailsResponse } from './dto/node-details.response';
import { NODE_ACTIVITY_REPOSITORY, type NodeActivityRepository } from '../../application/ports/node-activity.repository';
import { NodeStatus } from '../../domain/node-status';
import { Public } from '../../../auth/infrastructure/decorators/public.decorator';

@Controller('nodes')
export class NodesController {
  constructor(
    private readonly registerNode: RegisterNodeUseCase,
    @Optional() @Inject(NODE_ACTIVITY_REPOSITORY) private readonly nodes?: NodeActivityRepository,
  ) {}

  @Public()
  @Post('register')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  async register(@Body() input: RegisterNodeDto): Promise<RegisteredNodeResponse> {
    try {
      const node = await this.registerNode.execute({
        nodeId: input.node_id,
        firmwareVersion: input.firmware_version,
        ip: input.ip,
        logicalSegment: input.logical_segment,
      });
      return {
        node_id: node.nodeId,
        firmware_version: node.firmwareVersion,
        ip: node.ip,
        logical_segment: node.logicalSegment,
        registered_at: node.registeredAt.toISOString(),
        created_at: node.createdAt.toISOString(),
        updated_at: node.updatedAt.toISOString(),
        ...(node.status ? { status: node.status } : {}),
        ...(node.lastActivityAt ? { last_activity_at: node.lastActivityAt.toISOString() } : {}),
        ...(node.errorReason !== undefined ? { error_reason: node.errorReason } : {}),
      };
    } catch (error) {
      if (error instanceof InvalidNodeRegistrationError) throw new BadRequestException(error.message);
      throw error;
    }
  }

  @Get()
  @Header('Cache-Control', 'no-store')
  async list(): Promise<NodeDetailsResponse[]> {
    if (!this.nodes) return [];
    const all = await this.nodes.findAll();
    return all.map((node) => ({
      node_id: node.nodeId,
      firmware_version: node.firmwareVersion,
      ip: node.ip,
      logical_segment: node.logicalSegment,
      status: node.status ?? NodeStatus.ACTIVE,
      last_activity_at: (node.lastActivityAt ?? node.registeredAt).toISOString(),
      error_reason: node.errorReason ?? null,
      registered_at: node.registeredAt.toISOString(),
      created_at: node.createdAt.toISOString(),
      updated_at: node.updatedAt.toISOString(),
    }));
  }

  @Get(':id')
  @Header('Cache-Control', 'no-store')
  async getById(@Param('id') id: string): Promise<NodeDetailsResponse> {
    if (!this.nodes) throw new NotFoundException(`Node '${id}' not found`);
    const node = await this.nodes.findById(id);
    if (!node) throw new NotFoundException(`Node '${id}' not found`);
    return {
      node_id: node.nodeId,
      firmware_version: node.firmwareVersion,
      ip: node.ip,
      logical_segment: node.logicalSegment,
      status: node.status ?? NodeStatus.ACTIVE,
      last_activity_at: (node.lastActivityAt ?? node.registeredAt).toISOString(),
      error_reason: node.errorReason ?? null,
      registered_at: node.registeredAt.toISOString(),
      created_at: node.createdAt.toISOString(),
      updated_at: node.updatedAt.toISOString(),
    };
  }
}
