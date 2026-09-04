import { BadRequestException, Body, Controller, Header, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { RegisterNodeUseCase } from '../../application/register-node.use-case';
import { InvalidNodeRegistrationError } from '../../domain/node-registration';
import { RegisterNodeDto } from './dto/register-node.dto';
import type { RegisteredNodeResponse } from './dto/registered-node.response';

@Controller('nodes')
export class NodesController {
  constructor(private readonly registerNode: RegisterNodeUseCase) {}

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
      };
    } catch (error) {
      if (error instanceof InvalidNodeRegistrationError) throw new BadRequestException(error.message);
      throw error;
    }
  }
}
