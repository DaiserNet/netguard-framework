import { PrismaUserRepository } from '../../src/modules/auth/infrastructure/persistence/prisma-user.repository';
import type { PrismaService } from '../../src/shared/infrastructure/persistence/prisma.service';

describe('PrismaUserRepository (HU-018)', () => {
  let repository: PrismaUserRepository;
  let prisma: {
    user: {
      findUnique: jest.Mock;
      create: jest.Mock;
    };
  };

  const prismaUserRecord = {
    id: '11111111-2222-3333-4444-555555555555',
    username: 'auditor',
    passwordHash: 'scrypt$salt$hash',
    isActive: true,
    createdAt: new Date('2026-09-01T00:00:00.000Z'),
    updatedAt: new Date('2026-09-01T00:00:00.000Z'),
  };

  beforeEach(() => {
    prisma = {
      user: {
        findUnique: jest.fn(),
        create: jest.fn(),
      },
    };

    repository = new PrismaUserRepository(prisma as unknown as PrismaService);
  });

  it('findByUsername returns domain User when found', async () => {
    prisma.user.findUnique.mockResolvedValue(prismaUserRecord);

    const result = await repository.findByUsername('auditor');

    expect(prisma.user.findUnique).toHaveBeenCalledWith({ where: { username: 'auditor' } });
    expect(result).not.toBeNull();
    expect(result?.id).toBe(prismaUserRecord.id);
    expect(result?.username).toBe('auditor');
    expect(result?.passwordHash).toBe('scrypt$salt$hash');
    expect(result?.isActive).toBe(true);
  });

  it('findByUsername returns null when user does not exist', async () => {
    prisma.user.findUnique.mockResolvedValue(null);

    const result = await repository.findByUsername('missing');

    expect(result).toBeNull();
  });

  it('findById returns domain User when found', async () => {
    prisma.user.findUnique.mockResolvedValue(prismaUserRecord);

    const result = await repository.findById(prismaUserRecord.id);

    expect(prisma.user.findUnique).toHaveBeenCalledWith({ where: { id: prismaUserRecord.id } });
    expect(result).not.toBeNull();
    expect(result?.id).toBe(prismaUserRecord.id);
  });

  it('create persists user and returns domain User', async () => {
    prisma.user.create.mockResolvedValue(prismaUserRecord);

    const result = await repository.create({
      username: 'auditor',
      passwordHash: 'scrypt$salt$hash',
    });

    expect(prisma.user.create).toHaveBeenCalledWith({
      data: {
        username: 'auditor',
        passwordHash: 'scrypt$salt$hash',
      },
    });
    expect(result.id).toBe(prismaUserRecord.id);
    expect(result.username).toBe('auditor');
  });
});
