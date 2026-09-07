import type { NetworkAsset } from '../../domain/logical-topology';
export const ASSET_REPOSITORY = Symbol('ASSET_REPOSITORY');
export interface AssetRepository {
  findAll(): Promise<NetworkAsset[]>;
  findById(id: string): Promise<NetworkAsset | null>;
  create(value: NetworkAsset): Promise<NetworkAsset>;
}
