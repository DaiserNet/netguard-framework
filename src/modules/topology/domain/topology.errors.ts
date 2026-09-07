export class InvalidTopologyError extends Error {}
export class TopologyReferenceNotFoundError extends Error {}
export class DuplicateTopologyError extends Error {}
export class TopologyRepositoryError extends Error {
  constructor() { super('Topology persistence operation failed'); }
}
