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
    // Service with negative expiration so tokens expire immediately
    const expiredService = new CryptoTokenService(secret, -10);
    const token = await expiredService.sign({ sub: 'usr-exp', username: 'expired-user' });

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
