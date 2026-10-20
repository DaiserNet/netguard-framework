import { ConfigService } from '@nestjs/config';
import { HeartbeatTimeoutScheduler } from '../../src/modules/nodes/infrastructure/scheduling/heartbeat-timeout.scheduler';
import type { MarkStaleNodesInactiveUseCase } from '../../src/modules/nodes/application/mark-stale-nodes-inactive.use-case';

describe('HeartbeatTimeoutScheduler', () => {
  let markStaleNodes: jest.Mocked<MarkStaleNodesInactiveUseCase>;
  let config: ConfigService<never, true>;
  let scheduler: HeartbeatTimeoutScheduler;

  beforeEach(() => {
    jest.useFakeTimers();
    markStaleNodes = {
      execute: jest.fn().mockResolvedValue([]),
    } as unknown as jest.Mocked<MarkStaleNodesInactiveUseCase>;
    config = {
      get: jest.fn().mockReturnValue(5000),
    } as unknown as ConfigService<never, true>;
    scheduler = new HeartbeatTimeoutScheduler(markStaleNodes, config);
  });

  afterEach(() => {
    scheduler.onModuleDestroy();
    jest.useRealTimers();
  });

  it('tick() delegates directly to MarkStaleNodesInactiveUseCase', async () => {
    markStaleNodes.execute.mockResolvedValueOnce([{ nodeId: 'node-1' } as never]);

    await scheduler.tick();

    expect(markStaleNodes.execute.mock.calls).toHaveLength(1);
  });

  it('handles tick failure without crashing or throwing unhandled exception', async () => {
    markStaleNodes.execute.mockRejectedValueOnce(new Error('Database query timeout'));

    await expect(scheduler.tick()).resolves.toBeUndefined();
  });

  it('sets up periodic execution based on configured check interval', () => {
    scheduler.onModuleInit();

    expect(markStaleNodes.execute.mock.calls).toHaveLength(0);

    // Fast-forward 5000ms using fake timers without real sleep
    jest.advanceTimersByTime(5000);
    expect(markStaleNodes.execute.mock.calls).toHaveLength(1);

    jest.advanceTimersByTime(5000);
    expect(markStaleNodes.execute.mock.calls).toHaveLength(2);
  });

  it('cleans up interval timer on onModuleDestroy', () => {
    scheduler.onModuleInit();
    scheduler.onModuleDestroy();

    jest.advanceTimersByTime(10000);
    expect(markStaleNodes.execute.mock.calls).toHaveLength(0);
  });
});
