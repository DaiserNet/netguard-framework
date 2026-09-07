/* eslint-disable @typescript-eslint/unbound-method */
import { UnauthorizedException } from '@nestjs/common';
import { AuthController } from '../../src/modules/auth/infrastructure/http/auth.controller';
import { LoginUserUseCase } from '../../src/modules/auth/application/login-user.use-case';
import { InvalidCredentialsError, UserInactiveError } from '../../src/modules/auth/domain/errors/auth.errors';

describe('AuthController (HU-018)', () => {
  let controller: AuthController;
  let loginUseCase: jest.Mocked<LoginUserUseCase>;

  beforeEach(() => {
    loginUseCase = {
      execute: jest.fn(),
    } as unknown as jest.Mocked<LoginUserUseCase>;

    controller = new AuthController(loginUseCase);
  });

  it('successful login delegates to use case and returns formatted LoginResponse', async () => {
    loginUseCase.execute.mockResolvedValue({
      accessToken: 'sample.jwt.token',
      tokenType: 'Bearer',
      expiresIn: 3600,
      user: {
        id: 'usr-123',
        username: 'operator',
      },
    });

    const response = await controller.login({
      username: 'operator',
      password: 'valid-password',
    });

    expect(loginUseCase.execute).toHaveBeenCalledWith({
      username: 'operator',
      password: 'valid-password',
    });
    expect(response).toEqual({
      accessToken: 'sample.jwt.token',
      tokenType: 'Bearer',
      expiresIn: 3600,
      user: {
        id: 'usr-123',
        username: 'operator',
      },
    });
  });

  it('maps InvalidCredentialsError to 401 Unauthorized with generic message', async () => {
    loginUseCase.execute.mockRejectedValue(new InvalidCredentialsError());

    await expect(
      controller.login({ username: 'unknown', password: 'password' }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('maps UserInactiveError to 401 Unauthorized with generic message', async () => {
    loginUseCase.execute.mockRejectedValue(new UserInactiveError());

    await expect(
      controller.login({ username: 'inactive', password: 'password' }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('propagates unexpected internal error without swallowing', async () => {
    loginUseCase.execute.mockRejectedValue(new Error('Database crashed'));

    await expect(
      controller.login({ username: 'user', password: 'password' }),
    ).rejects.toThrow('Database crashed');
  });
});
