import { AuditStrategyRegistry } from '../../src/modules/audits/application/strategies/audit-strategy.registry';
import type { AuditStrategy } from '../../src/modules/audits/application/strategies/audit.strategy';

function strategy(vector: string): AuditStrategy {
  return { vector, prepare: (context) => ({ ...context, vector }) };
}

describe('AuditStrategyRegistry', () => {
  it('selects an independently registered strategy and preserves context', () => {
    const first = strategy('test-one');
    const second = strategy('test-two');
    const registry = new AuditStrategyRegistry([first, second]);
    const context = { auditId: 'audit', nodeId: 'node', parameters: { sample: true } };
    expect(registry.resolve('test-two')).toBe(second);
    expect(registry.resolve('test-two').prepare(context)).toEqual({ ...context, vector: 'test-two' });
  });

  it('rejects duplicate registrations', () => {
    expect(() => new AuditStrategyRegistry([strategy('test'), strategy('test')])).toThrow('Duplicate');
  });

  it.each(['', ' ', ' test'])('rejects invalid vector %p', (vector) => {
    expect(() => new AuditStrategyRegistry([strategy(vector)])).toThrow('vector');
  });

  it('fails explicitly for unsupported vectors, including an empty MVP registry', () => {
    expect(() => new AuditStrategyRegistry([]).resolve('not-implemented')).toThrow('Unsupported');
  });
});
