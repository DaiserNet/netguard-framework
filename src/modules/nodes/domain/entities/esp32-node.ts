export interface NodeRegistration {
  readonly nodeId: string;
  readonly firmwareVersion: string;
  readonly ip: string;
  readonly logicalSegment: string;
}

export interface Esp32Node extends NodeRegistration {
  /** Most recent registration received by the server, not proof of current availability. */
  readonly registeredAt: Date;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}
