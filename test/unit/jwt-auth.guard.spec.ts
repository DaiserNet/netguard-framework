/* eslint-disable @typescript-eslint/unbound-method */
import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtAuthGuard } from '../../src/modules/auth/infrastructure/guards/jwt-auth.guard';
import type { TokenServicePort } from '../../src/modules/auth/application/ports/token-service.port';

describe('JwtAuthGuard (HU-018)', () => {
  let guard: JwtAuthGuard;
  let reflector: jest.Mocked<Reflector>;
  let tokenService: jest.Mocked<TokenServicePort>;

  const mockExecutionContext = (
    headers: Record<string, string | undefined> = {},
    isHttp = true,
  ): { context: ExecutionContext; request: { headers: Record<string, string | undefined>; user?: unknown } } => {
    const request = { headers, user: undefined };
    const context = {
      getHandler: jest.fn(),
      getClass: jest.fn(),
      getType: jest.fn().mockReturnValue(isHttp ? 'http' : 'ws'),
      switchToHttp: jest.fn().mockReturnValue({
        getRequest: jest.fn().mockReturnValue(request),
      }),
    } as unknown as ExecutionContext;

    return { context, request };
  };

  beforeEach(() => {
    reflector = {
      getAllAndOverride: jest.fn(),
    } as unknown as jest.Mocked<Reflector>;

    tokenService = {
      sign: jest.fn(),
      verify: jest.fn(),
      getExpiresInSeconds: jest.fn(),
    };

    guard = new JwtAuthGuard(reflector, tokenService);
  });

  it('g) valid Bearer token authorizes the request and attaches user identity', async () => {
    reflector.getAllAndOverride.mockReturnValue(false);
    tokenService.verify.mockResolvedValue({ sub: 'user-uuid-123', username: 'auditor' });

    const { context, request } = mockExecutionContext({
      authorization: 'Bearer valid.token.here',
    });

    const canActivate = await guard.canActivate(context);

    expect(canActivate).toBe(true);
    expect(tokenService.verify).toHaveBeenCalledWith('valid.token.here');
    expect(request.user).toEqual({ id: 'user-uuid-123', username: 'auditor' });
  });

  it('h) missing Authorization header rejects with 401 Unauthorized', async () => {
    reflector.getAllAndOverride.mockReturnValue(false);

    const { context } = mockExecutionContext({});

    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(UnauthorizedException);
    expect(tokenService.verify).not.toHaveBeenCalled();
  });

  it('i) invalid token rejects with 401 Unauthorized', async () => {
    reflector.getAllAndOverride.mockReturnValue(false);
    tokenService.verify.mockRejectedValue(new Error('Invalid token signature'));

    const { context } = mockExecutionContext({
      authorization: 'Bearer invalid.tampered.token',
    });

    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('j) expired token rejects with 401 Unauthorized', async () => {
    reflector.getAllAndOverride.mockReturnValue(false);
    tokenService.verify.mockRejectedValue(new Error('Token expired'));

    const { context } = mockExecutionContext({
      authorization: 'Bearer expired.token.here',
    });

    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('k) identity extracted correctly from token into request.user', async () => {
    reflector.getAllAndOverride.mockReturnValue(false);
    tokenService.verify.mockResolvedValue({ sub: 'op-456', username: 'lead-auditor' });

    const { context, request } = mockExecutionContext({
      authorization: 'Bearer lead.operator.jwt',
    });

    await guard.canActivate(context);

    expect(request.user).toEqual({ id: 'op-456', username: 'lead-auditor' });
  });

  it('allows request when endpoint is marked with @Public() metadata', async () => {
    reflector.getAllAndOverride.mockReturnValue(true);

    const { context } = mockExecutionContext({});

    const canActivate = await guard.canActivate(context);

    expect(canActivate).toBe(true);
    expect(tokenService.verify).not.toHaveBeenCalled();
  });

  it('allows non-HTTP contexts (e.g. WebSocket handshake/messages) to pass through', async () => {
    reflector.getAllAndOverride.mockReturnValue(false);

    const { context } = mockExecutionContext({}, false);

    const canActivate = await guard.canActivate(context);

    expect(canActivate).toBe(true);
    expect(tokenService.verify).not.toHaveBeenCalled();
  });

  it('rejects malformed Authorization header (e.g. not Bearer scheme) with 401 Unauthorized', async () => {
    reflector.getAllAndOverride.mockReturnValue(false);

    const { context } = mockExecutionContext({
      authorization: 'Basic dXNlcjpwYXNz',
    });

    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(UnauthorizedException);
    expect(tokenService.verify).not.toHaveBeenCalled();
  });
});
