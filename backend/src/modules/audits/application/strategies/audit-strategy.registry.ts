import type { AuditStrategy } from './audit.strategy';

export const AUDIT_STRATEGIES = Symbol('AUDIT_STRATEGIES');

export class AuditStrategyRegistry {
  private readonly strategies = new Map<string, AuditStrategy>();

  constructor(strategies: readonly AuditStrategy[]) {
    for (const strategy of strategies) {
      if (!strategy.vector.trim() || strategy.vector !== strategy.vector.trim()) {
        throw new Error('Audit strategy vector must be non-empty and have no surrounding whitespace');
      }
      if (this.strategies.has(strategy.vector)) {
        throw new Error('Duplicate audit strategy: ' + strategy.vector);
      }
      this.strategies.set(strategy.vector, strategy);
    }
  }

  resolve(vector: string): AuditStrategy {
    const strategy = this.strategies.get(vector);
    if (!strategy) {
      throw new Error('Unsupported audit vector: ' + vector);
    }
    return strategy;
  }
}
