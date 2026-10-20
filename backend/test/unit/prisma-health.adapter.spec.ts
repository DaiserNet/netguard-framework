import { Logger } from '@nestjs/common';
import { PrismaHealthAdapter } from '../../src/modules/health/infrastructure/prisma-health.adapter';
import type { PrismaService } from '../../src/shared/infrastructure/persistence/prisma.service';

describe('PrismaHealthAdapter', () => {
  const prisma: jest.Mocked<Pick<PrismaService, '$queryRaw'>> = { $queryRaw: jest.fn() };
  const adapter = new PrismaHealthAdapter(prisma);

  it('checks connectivity with a read-only query and reports up', async () => {
    prisma.$queryRaw.mockResolvedValue([{ '?column?': 1 }]);

    await expect(adapter.check()).resolves.toBe('up');
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
    expect(prisma.$queryRaw.mock.calls[0]?.[0]).toEqual(['SELECT 1']);
  });

  it('reports an infrastructure failure as down, redacts details, and allows recovery', async () => {
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const secret = 'postgresql://operator:secret@database/private';
    prisma.$queryRaw.mockRejectedValueOnce(new Error(secret)).mockResolvedValueOnce([{ '?column?': 1 }]);

    await expect(adapter.check()).resolves.toBe('down');
    expect(warn).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(warn.mock.calls)).not.toContain(secret);
    await expect(adapter.check()).resolves.toBe('up');
  });
});
