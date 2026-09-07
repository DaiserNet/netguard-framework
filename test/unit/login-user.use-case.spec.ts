/* eslint-disable @typescript-eslint/unbound-method */
import { LoginUserUseCase } from '../../src/modules/auth/application/login-user.use-case';
import type { UserRepository } from '../../src/modules/auth/application/ports/user.repository';
import type { PasswordHasherPort } from '../../src/modules/auth/application/ports/password-hasher.port';
import type { TokenServicePort } from '../../src/modules/auth/application/ports/token-service.port';
import { User } from '../../src/modules/auth/domain/user';
import { InvalidCredentialsError } from '../../src/modules/auth/domain/errors/auth.errors';

describe('LoginUserUseCase (HU-018)', () => {
  let userRepository: jest.Mocked<UserRepository>;
  let passwordHasher: jest.Mocked<PasswordHasherPort>;
  let tokenService: jest.Mocked<TokenServicePort>;
  let useCase: LoginUserUseCase;

  const mockUser = new User({
    id: '11111111-1111-1111-1111-111111111111',
    username: 'auditor',
    passwordHash: 'scrypt$salt$hash',
    isActive: true,
    createdAt: new Date('2026-09-01T00:00:00.000Z'),
    updatedAt: new Date('2026-09-01T00:00:00.000Z'),
  });

  beforeEach(() => {
    userRepository = {
      findByUsername: jest.fn(),
      findById: jest.fn(),
      create: jest.fn(),
    };

    passwordHasher = {
      hash: jest.fn(),
      compare: jest.fn(),
    };

    tokenService = {
      sign: jest.fn().mockResolvedValue('valid.jwt.token'),
      verify: jest.fn(),
      getExpiresInSeconds: jest.fn().mockReturnValue(3600),
    };

    useCase = new LoginUserUseCase(userRepository, passwordHasher, tokenService);
  });

  it('a) valid user + valid password: finds user, compares hash, generates JWT, returns token response', async () => {
    userRepository.findByUsername.mockResolvedValue(mockUser);
    passwordHasher.compare.mockResolvedValue(true);

    const result = await useCase.execute({
      username: 'auditor',
      password: 'valid-password',
    });

    expect(userRepository.findByUsername).toHaveBeenCalledWith('auditor');
    expect(passwordHasher.compare).toHaveBeenCalledWith('valid-password', mockUser.passwordHash);
    expect(tokenService.sign).toHaveBeenCalledWith({
      sub: mockUser.id,
      username: mockUser.username,
    });
    expect(result).toEqual({
      accessToken: 'valid.jwt.token',
      tokenType: 'Bearer',
      expiresIn: 3600,
      user: {
        id: mockUser.id,
        username: mockUser.username,
      },
    });
  });

  it('b) non-existent user: throws InvalidCredentialsError and does NOT generate token', async () => {
    userRepository.findByUsername.mockResolvedValue(null);

    await expect(
      useCase.execute({ username: 'missing-user', password: 'any-password' }),
    ).rejects.toBeInstanceOf(InvalidCredentialsError);

    expect(passwordHasher.compare).not.toHaveBeenCalled();
    expect(tokenService.sign).not.toHaveBeenCalled();
  });

  it('c) incorrect password: throws InvalidCredentialsError and does NOT generate token', async () => {
    userRepository.findByUsername.mockResolvedValue(mockUser);
    passwordHasher.compare.mockResolvedValue(false);

    await expect(
      useCase.execute({ username: 'auditor', password: 'wrong-password' }),
    ).rejects.toBeInstanceOf(InvalidCredentialsError);

    expect(passwordHasher.compare).toHaveBeenCalledWith('wrong-password', mockUser.passwordHash);
    expect(tokenService.sign).not.toHaveBeenCalled();
  });

  it('d) inactive user: rejects authentication and does NOT generate token', async () => {
    const inactiveUser = new User({
      ...mockUser,
      isActive: false,
    });
    userRepository.findByUsername.mockResolvedValue(inactiveUser);

    await expect(
      useCase.execute({ username: 'auditor', password: 'valid-password' }),
    ).rejects.toThrow();

    expect(passwordHasher.compare).not.toHaveBeenCalled();
    expect(tokenService.sign).not.toHaveBeenCalled();
  });

  it('e) repository error: propagates error consistently', async () => {
    userRepository.findByUsername.mockRejectedValue(new Error('DB connection failed'));

    await expect(
      useCase.execute({ username: 'auditor', password: 'valid-password' }),
    ).rejects.toThrow('DB connection failed');
  });

  it('f) passwordHash never appears in response', async () => {
    userRepository.findByUsername.mockResolvedValue(mockUser);
    passwordHasher.compare.mockResolvedValue(true);

    const result = await useCase.execute({ username: 'auditor', password: 'valid-password' });
    expect(result).not.toHaveProperty('passwordHash');
    expect(result.user).not.toHaveProperty('passwordHash');
  });

  it('l) invalid login does not distinguish between missing user and incorrect password', async () => {
    userRepository.findByUsername.mockResolvedValue(null);
    let missingUserError: Error | undefined;
    try {
      await useCase.execute({ username: 'notfound', password: 'password' });
    } catch (err) {
      missingUserError = err as Error;
    }

    userRepository.findByUsername.mockResolvedValue(mockUser);
    passwordHasher.compare.mockResolvedValue(false);
    let wrongPasswordError: Error | undefined;
    try {
      await useCase.execute({ username: 'auditor', password: 'wrong' });
    } catch (err) {
      wrongPasswordError = err as Error;
    }

    expect(missingUserError).toBeDefined();
    expect(wrongPasswordError).toBeDefined();
    expect(missingUserError?.message).toBe(wrongPasswordError?.message);
    expect(missingUserError?.constructor.name).toBe(wrongPasswordError?.constructor.name);
  });

  it('m) token payload does not contain password or passwordHash', async () => {
    userRepository.findByUsername.mockResolvedValue(mockUser);
    passwordHasher.compare.mockResolvedValue(true);

    await useCase.execute({ username: 'auditor', password: 'valid-password' });
    expect(tokenService.sign).toHaveBeenCalledTimes(1);
    const callArgs = tokenService.sign.mock.calls[0];
    expect(callArgs).toBeDefined();
    const signedPayload = callArgs?.[0];
    expect(signedPayload).not.toHaveProperty('password');
    expect(signedPayload).not.toHaveProperty('passwordHash');
  });
});
