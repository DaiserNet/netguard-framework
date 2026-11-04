import type { Environment } from '../../src/config/environment';
import { UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtStrategy } from '../../src/modules/auth/strategies/jwt.strategy';
import { AuthService } from '../../src/modules/auth/auth.service';

describe('JwtStrategy', () => {
  let strategy: JwtStrategy;
  let authServiceMock: {
    validatePayload: jest.Mock;
  };
  let configServiceMock: {
    get: jest.Mock;
  };

  beforeEach(() => {
    authServiceMock = {
      validatePayload: jest.fn(),
    };

    configServiceMock = {
      get: jest.fn((key: string) => {
        if (key === 'JWT_SECRET') return 'super_secret_jwt_key_netguard_tesina_2026_dev';
        return null;
      }),
    };

    strategy = new JwtStrategy(
      authServiceMock as unknown as AuthService,
      configServiceMock as unknown as ConfigService<Environment, true>,
    );
  });

  describe('validate', () => {
    it('debe validar y retornar el operador autenticado a partir del payload decodificado', async () => {
      const payload = {
        sub: 'user-uuid-1234',
        username: 'operator',
        role: 'OPERATOR',
      };

      const expectedUser = {
        id: 'user-uuid-1234',
        username: 'operator',
        role: 'OPERATOR',
      };

      authServiceMock.validatePayload.mockResolvedValue(expectedUser);

      const result = await strategy.validate(payload);

      expect(authServiceMock.validatePayload).toHaveBeenCalledWith(payload);
      expect(result).toEqual(expectedUser);
    });

    it('debe lanzar UnauthorizedException si el operador no existe o se encuentra inactivo', async () => {
      const payload = {
        sub: 'user-uuid-revoked',
        username: 'revoked_user',
        role: 'OPERATOR',
      };

      authServiceMock.validatePayload.mockResolvedValue(null);

      await expect(strategy.validate(payload)).rejects.toThrow(UnauthorizedException);
      expect(authServiceMock.validatePayload).toHaveBeenCalledWith(payload);
    });
  });
});
