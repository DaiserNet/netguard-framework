export const TARGET_LOOKUP_PORT = Symbol('TARGET_LOOKUP_PORT');

export interface TargetLookupPort {
  existsById(targetId: string): Promise<boolean>;
}
