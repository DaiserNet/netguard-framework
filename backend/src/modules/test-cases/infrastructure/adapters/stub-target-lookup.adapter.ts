import { Injectable } from '@nestjs/common';
import type { TargetLookupPort } from '../../application/ports/target-lookup.port';

@Injectable()
export class StubTargetLookupAdapter implements TargetLookupPort {
  existsById(targetId: string): Promise<boolean> {
    return Promise.resolve(typeof targetId === 'string' && targetId.trim().length > 0);
  }
}
