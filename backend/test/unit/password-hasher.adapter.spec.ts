import { CryptoPasswordHasher } from '../../src/modules/auth/infrastructure/adapters/crypto-password-hasher.adapter';

describe('CryptoPasswordHasher (HU-018)', () => {
  let hasher: CryptoPasswordHasher;

  beforeEach(() => {
    hasher = new CryptoPasswordHasher();
  });

  it('generates a secure scrypt hash containing salt and derived key', async () => {
    const password = 'SecurePassword123!';
    const hash = await hasher.hash(password);

    expect(typeof hash).toBe('string');
    const parts = hash.split('$');
    expect(parts.length).toBe(3);
    expect(parts[0]).toBe('scrypt');
    expect(parts[1]).toHaveLength(32); // 16 bytes in hex
    expect(parts[2]).toHaveLength(128); // 64 bytes in hex
  });

  it('generates different hashes for the same password due to random salt', async () => {
    const password = 'SamePassword';
    const hash1 = await hasher.hash(password);
    const hash2 = await hasher.hash(password);

    expect(hash1).not.toBe(hash2);
  });

  it('compares correctly when password matches hash', async () => {
    const password = 'MatchingPassword456!';
    const hash = await hasher.hash(password);

    const isValid = await hasher.compare(password, hash);
    expect(isValid).toBe(true);
  });

  it('compares correctly and returns false when password is wrong', async () => {
    const password = 'OriginalPassword';
    const hash = await hasher.hash(password);

    const isValid = await hasher.compare('WrongPassword', hash);
    expect(isValid).toBe(false);
  });

  it('returns false for malformed hash strings gracefully without crashing', async () => {
    expect(await hasher.compare('pass', 'plain-text-not-a-hash')).toBe(false);
    expect(await hasher.compare('pass', 'scrypt$short')).toBe(false);
    expect(await hasher.compare('pass', 'bcrypt$salt$hash')).toBe(false);
    expect(await hasher.compare('pass', 'scrypt$invalidhex$nothex')).toBe(false);
  });
});
