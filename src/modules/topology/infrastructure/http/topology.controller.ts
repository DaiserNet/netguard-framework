import { BadRequestException, Body, ConflictException, Controller, Get, Header, InternalServerErrorException, NotFoundException, Post } from '@nestjs/common';
import { GetTopologyUseCase } from '../../application/get-topology.use-case';
import { ConfigureTopologyUseCase } from '../../application/configure-topology.use-case';
import { DuplicateTopologyError, InvalidTopologyError, TopologyReferenceNotFoundError } from '../../domain/topology.errors';
import { CreateAssetDto, CreateEdgeDto, CreateSegmentDto } from './dto/create-topology.dto';
import { toTopologyResponse, type TopologyResponse } from './dto/topology.response';

@Controller('topology')
export class TopologyController {
  constructor(private readonly getTopology: GetTopologyUseCase, private readonly configureTopology: ConfigureTopologyUseCase) {}
  @Get() @Header('Cache-Control', 'no-store')
  get(): Promise<TopologyResponse> { return this.respond(async () => toTopologyResponse(await this.getTopology.execute())); }
  @Post('segments') @Header('Cache-Control', 'no-store')
  createSegment(@Body() input: CreateSegmentDto): Promise<CreateSegmentDto> {
    return this.respond(() => this.configureTopology.createSegment({ id: input.id, name: input.name, cidr: input.cidr ?? null, type: input.type ?? null }));
  }
  @Post('assets') @Header('Cache-Control', 'no-store')
  createAsset(@Body() input: CreateAssetDto): Promise<CreateAssetDto> {
    return this.respond(() => this.configureTopology.createAsset({ id: input.id, name: input.name, type: input.type, segmentId: input.segmentId, ip: input.ip ?? null }));
  }
  @Post('edges') @Header('Cache-Control', 'no-store')
  createEdge(@Body() input: CreateEdgeDto): Promise<CreateEdgeDto & { id: string }> {
    return this.respond(() => this.configureTopology.createEdge({ source: input.source, target: input.target, relation: input.relation }));
  }
  private async respond<T>(operation: () => Promise<T>): Promise<T> {
    try { return await operation(); } catch (error) {
      if (error instanceof InvalidTopologyError) throw new BadRequestException(error.message);
      if (error instanceof TopologyReferenceNotFoundError) throw new NotFoundException(error.message);
      if (error instanceof DuplicateTopologyError) throw new ConflictException(error.message);
      throw new InternalServerErrorException('Topology operation failed');
    }
  }
}
