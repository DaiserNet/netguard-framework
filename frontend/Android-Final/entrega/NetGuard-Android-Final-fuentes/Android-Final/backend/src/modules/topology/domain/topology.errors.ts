export class InvalidTopologyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidTopologyError';
  }
}

export class TopologyReferenceNotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TopologyReferenceNotFoundError';
  }
}

export class AirGappedContainmentError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AirGappedContainmentError';
  }
}

export class DuplicateTopologyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DuplicateTopologyError';
  }
}
