import { Prisma } from '../../../../generated/prisma/client';
import { DuplicateTopologyError, InvalidTopologyError, TopologyReferenceNotFoundError, TopologyRepositoryError } from '../../domain/topology.errors';
export async function topologyWrite<T>(operation: () => Promise<T>): Promise<T> {
  try { return await operation(); } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === 'P2002') throw new DuplicateTopologyError('Logical topology element already exists');
      if (error.code === 'P2003') throw new TopologyReferenceNotFoundError('Topology reference does not exist');
      if (error.code === 'P2004' || error.code === 'P2023') throw new InvalidTopologyError('Invalid topology configuration');
    }
    throw new TopologyRepositoryError();
  }
}
