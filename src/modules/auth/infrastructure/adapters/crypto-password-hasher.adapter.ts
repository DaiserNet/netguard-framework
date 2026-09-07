import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import type { PasswordHasherPort } from '../../application/ports/password-hasher.port';

const scryptAsync = promisify(scrypt);

export class CryptoPasswordHasher implements PasswordHasherPort {
  private readonly keyLength = 64;

  async hash(password: string): Promise<string> {
    const salt = randomBytes(16).toString('hex');
    const derivedKey = (await scryptAsync(password, salt, this.keyLength)) as Buffer;
    return `scrypt$${salt}$${derivedKey.toString('hex')}`;
  }

  async compare(password: string, hash: string): Promise<boolean> {
    const parts = hash.split('$');
    if (parts.length !== 3 || parts[0] !== 'scrypt') {
      return false;
    }

    const salt = parts[1];
    const expectedHex = parts[2];
    if (!salt || !expectedHex || expectedHex.length < 32 || expectedHex.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(expectedHex)) {
      return false;
    }

    try {
      const expectedBuffer = Buffer.from(expectedHex, 'hex');
      const derivedKey = (await scryptAsync(password, salt, expectedBuffer.length)) as Buffer;
      if (expectedBuffer.length !== derivedKey.length) {
        return false;
      }
      return timingSafeEqual(expectedBuffer, derivedKey);
    } catch {
      return false;
    }
  }
}
