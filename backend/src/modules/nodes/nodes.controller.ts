import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post } from '@nestjs/common';
import { NodesService } from './nodes.service';
import { RegisterNodeDto } from './dto/register-node.dto';

@Controller('nodes')
export class NodesController {
  constructor(private readonly nodesService: NodesService) {}

  @Post('register')
  @HttpCode(HttpStatus.OK)
  async register(@Body() dto: RegisterNodeDto) {
    return this.nodesService.register(dto);
  }

  @Get()
  async findAll() {
    return this.nodesService.findAll();
  }

  @Get(':id')
  async findById(@Param('id') id: string) {
    return this.nodesService.findById(id);
  }
}
