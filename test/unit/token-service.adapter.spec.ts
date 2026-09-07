import { createHmac } from 'node:crypto';
import { CryptoTokenService } from '../../src/modules/auth/infrastructure/adapters/crypto-token.adapter';

describe('CryptoTokenService (HU-018)', () => {
  const secret = 'test-secret-key-32-characters-minimum-for-security!';
  let tokenService: CryptoTokenService;

  beforeEach(() => {
    tokenService = new CryptoTokenService(secret, 3600);
  });

  it('rejects empty secret on instantiation', () => {
    expect(() => new CryptoTokenService('', 3600)).toThrow('JWT secret must not be empty');
  });

  it('signs and verifies a valid token extracting identity', async () => {
    const identity = { sub: 'usr-123', username: 'auditor' };
    const token = await tokenService.sign(identity);

    expect(typeof token).toBe('string');
    expect(token.split('.').length).toBe(3);

    const verified = await tokenService.verify(token);
    expect(verified).toEqual({
      sub: 'usr-123',
      username: 'auditor',
    });
  });

  it('rejects tampered token signature', async () => {
    const identity = { sub: 'usr-123', username: 'auditor' };
    const token = await tokenService.sign(identity);

    const parts = token.split('.');
    const tamperedPayload = Buffer.from(JSON.stringify({ sub: 'usr-999', username: 'hacker' })).toString('base64url');
    const tamperedToken = `${parts[0]}.${tamperedPayload}.${parts[2]}`;

    await expect(tokenService.verify(tamperedToken)).rejects.toThrow('Invalid token signature');
  });

  it('rejects token signed with a different secret', async () => {
    const otherService = new CryptoTokenService('different-secret-for-signing-tokens-12345', 3600);
    const token = await otherService.sign({ sub: 'usr-1', username: 'user' });

    await expect(tokenService.verify(token)).rejects.toThrow('Invalid token signature');
  });

  it('rejects expired token', async () => {
    const token = await tokenService.sign({ sub: 'usr-exp', username: 'expired-user' });
    jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 3600000);

    await expect(tokenService.verify(token)).rejects.toThrow('Token expired');
  });

  it('rejects malformed token structure', async () => {
    await expect(tokenService.verify('not-a-jwt')).rejects.toThrow('Invalid token structure');
    await expect(tokenService.verify('part1.part2')).rejects.toThrow('Invalid token structure');
  });

  it('returns configured expiresIn in seconds', () => {
    expect(tokenService.getExpiresInSeconds()).toBe(3600);
  });
});

describe('HU-018 signed malformed JWTs', () => {
  const secret = 'unit-test-only-secret-with-32-characters';
  const service = new CryptoTokenService(secret, 3600);
  function signed(payload: unknown, header: unknown = { alg: 'HS256', typ: 'JWT' }): string {
    const data = [header, payload].map(value => Buffer.from(JSON.stringify(value)).toString('base64url')).join('.');
    return data + '.' + createHmac('sha256', secret).update(data).digest('base64url');
  }
  const now = Math.floor(Date.now() / 1000);
  const valid = { sub: 'user', username: 'operator', iat: now, exp: now + 3600 };
  it.each([null, [], 'payload', { ...valid, sub: 42 }, { ...valid, username: {} },
    { ...valid, sub: ' ' }, { ...valid, iat: undefined }, { ...valid, iat: now + 50 },
    { ...valid, exp: '9999999999' }, { ...valid, nbf: now + 10 }, { ...valid, exp: 1e100 }])('rejects invalid claims %p', async payload => {
    await expect(service.verify(signed(payload))).rejects.toThrow();
  });
  it.each([null, { alg: 'none', typ: 'JWT' }, { alg: 'HS512', typ: 'JWT' },
    { alg: 'HS256', typ: 'JWT', crit: ['custom'] }])('rejects unsupported header %p', async header => {
    await expect(service.verify(signed(valid, header))).rejects.toThrow();
  });
  it.each([0, -1, NaN, Infinity, 1.5])('rejects invalid lifetime %p', lifetime => {
    expect(() => new CryptoTokenService(secret, lifetime)).toThrow();
  });
  it('signs only the minimal public claims', async () => {
    const identity = { sub: 'user', username: 'operator', password: 'private', passwordHash: 'private' };
    const token = await service.sign(identity);
    const payload: unknown = JSON.parse(Buffer.from(token.split('.')[1]!, 'base64url').toString());
    expect(payload).toEqual({ sub: 'user', username: 'operator', iat: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + 3600 });
  });
});
