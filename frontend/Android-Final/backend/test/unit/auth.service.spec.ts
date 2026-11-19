import type { Environment } from '../../src/config/environment';
import { ConflictException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { AuthService } from '../../src/modules/auth/auth.service';
import { PrismaService } from '../../src/shared/infrastructure/persistence/prisma.service';

describe('AuthService', () => {
  let service: AuthService;
  let prismaMock: {
    user: {
      findUnique: jest.Mock;
      create: jest.Mock;
    };
  };
  let jwtServiceMock: {
    signAsync: jest.Mock;
  };
  let configServiceMock: {
    get: jest.Mock;
  };

  const defaultPassword = 'StrongPassword2026!';
  let defaultHash: string;

  beforeAll(async () => {
    // Calculo de hash real para validacion criptografica en suite de pruebas
    defaultHash = await bcrypt.hash(defaultPassword, 10);
  });

  beforeEach(() => {
    prismaMock = {
      user: {
        findUnique: jest.fn(),
        create: jest.fn(),
      },
    };

    jwtServiceMock = {
      signAsync: jest.fn().mockResolvedValue('mocked-signed-jwt-token'),
    };

    configServiceMock = {
      get: jest.fn((key: string) => {
        if (key === 'JWT_EXPIRES_IN') return '8h';
        if (key === 'JWT_SECRET') return 'super_secret_jwt_key_netguard_tesina_2026_dev';
        return null;
      }),
    };

    service = new AuthService(
      prismaMock as unknown as PrismaService,
      jwtServiceMock as unknown as JwtService,
      configServiceMock as unknown as ConfigService<Environment, true>,
    );
  });

  describe('Criptografia y Hashing', () => {
    it('debe generar un hash bcrypt valido y comparar contrasenas correctamente', async () => {
      const plain = 'AuditSecPassword2026';
      const hash = await service.hashPassword(plain);

      expect(hash).toBeDefined();
      expect(hash).toMatch(/^\$2[abxy]?\$\d+\$/);

      const isMatch = await service.comparePasswords(plain, hash);
      expect(isMatch).toBe(true);

      const isNotMatch = await service.comparePasswords('WrongPassword', hash);
      expect(isNotMatch).toBe(false);
    });
  });

  describe('login', () => {
    it('debe autenticar exitosamente y retornar token JWT con datos publicos del operador', async () => {
      const mockUser = {
        id: '9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d',
        username: 'operator',
        passwordHash: defaultHash,
        isActive: true,
      };

      prismaMock.user.findUnique.mockResolvedValue(mockUser);

      const result = await service.login({
        username: 'operator',
        password: defaultPassword,
      });

      expect(result).toBeDefined();
      expect(result.access_token).toBe('mocked-signed-jwt-token');
      expect(result.expiresIn).toBe('8h');
      expect(result.user).toEqual({
        id: mockUser.id,
        username: mockUser.username,
        role: 'OPERATOR',
      });
      expect((result.user as unknown as Record<string, unknown>).passwordHash).toBeUndefined();
      expect(jwtServiceMock.signAsync).toHaveBeenCalledWith({
        sub: mockUser.id,
        username: mockUser.username,
        role: 'OPERATOR',
      });
    });

    it('debe rechazar con UnauthorizedException ante usuario inexistente', async () => {
      prismaMock.user.findUnique.mockResolvedValue(null);

      await expect(
        service.login({
          username: 'unknown_user',
          password: defaultPassword,
        }),
      ).rejects.toThrow(UnauthorizedException);
    });

    it('debe rechazar con UnauthorizedException ante contrasena incorrecta', async () => {
      const mockUser = {
        id: '9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d',
        username: 'operator',
        passwordHash: defaultHash,
        isActive: true,
      };

      prismaMock.user.findUnique.mockResolvedValue(mockUser);

      await expect(
        service.login({
          username: 'operator',
          password: 'IncorrectPassword',
        }),
      ).rejects.toThrow(UnauthorizedException);
    });

    it('debe rechazar con UnauthorizedException si el operador se encuentra inactivo', async () => {
      const mockInactiveUser = {
        id: '9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d',
        username: 'inactive_op',
        passwordHash: defaultHash,
        isActive: false,
      };

      prismaMock.user.findUnique.mockResolvedValue(mockInactiveUser);

      await expect(
        service.login({
          username: 'inactive_op',
          password: defaultPassword,
        }),
      ).rejects.toThrow(UnauthorizedException);
    });
  });

  describe('register', () => {
    it('debe registrar un nuevo operador hasheando su contrasena', async () => {
      prismaMock.user.findUnique.mockResolvedValue(null);
      prismaMock.user.create.mockImplementation(({ data }: { data: { username: string; passwordHash: string } }) =>
        Promise.resolve({
          id: 'user-new-uuid',
          username: data.username,
          passwordHash: data.passwordHash,
          isActive: true,
        }),
      );

      const registered = await service.register({
        username: 'new_operator',
        password: defaultPassword,
        role: 'OPERATOR',
      });

      expect(registered).toEqual({
        id: 'user-new-uuid',
        username: 'new_operator',
        role: 'OPERATOR',
      });
      expect(prismaMock.user.create).toHaveBeenCalled();
    });

    it('debe rechazar con ConflictException si el nombre de usuario ya existe', async () => {
      prismaMock.user.findUnique.mockResolvedValue({ id: 'existing-id' });

      await expect(
        service.register({
          username: 'duplicate_user',
          password: defaultPassword,
        }),
      ).rejects.toThrow(ConflictException);
    });
  });

  describe('validatePayload', () => {
    it('debe retornar datos del operador activo para un payload valido', async () => {
      const mockUser = {
        id: 'valid-user-id',
        username: 'admin',
        isActive: true,
      };

      prismaMock.user.findUnique.mockResolvedValue(mockUser);

      const user = await service.validatePayload({
        sub: 'valid-user-id',
        username: 'admin',
        role: 'ADMIN',
      });

      expect(user).toEqual({
        id: mockUser.id,
        username: mockUser.username,
        role: 'ADMIN',
      });
    });

    it('debe retornar null si el usuario no existe o esta inactivo', async () => {
      prismaMock.user.findUnique.mockResolvedValue(null);

      const notFound = await service.validatePayload({
        sub: 'missing-id',
        username: 'missing_user',
        role: 'OPERATOR',
      });

      expect(notFound).toBeNull();
    });
  });
});
