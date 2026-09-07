import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../../shared/infrastructure/persistence/prisma.service';
import type { AssetRepository } from '../../application/ports/asset.repository';
import type { NetworkAsset } from '../../domain/logical-topology';
import { topologyWrite } from './topology-persistence-error';
@Injectable()
export class PrismaAssetRepository implements AssetRepository {
  constructor(private readonly prisma: PrismaService) {}
  findAll(): Promise<NetworkAsset[]> { return this.prisma.networkAsset.findMany({ orderBy: { id: 'asc' } }); }
  findById(id: string): Promise<NetworkAsset | null> { return this.prisma.networkAsset.findUnique({ where: { id } }); }
  create(value: NetworkAsset): Promise<NetworkAsset> { return topologyWrite(() => this.prisma.networkAsset.create({ data: value })); }
}
