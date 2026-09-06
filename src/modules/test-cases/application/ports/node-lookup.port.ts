export const NODE_LOOKUP_PORT = Symbol('NODE_LOOKUP_PORT');

export interface NodeLookupPort {
  existsById(nodeId: string): Promise<boolean>;
}
