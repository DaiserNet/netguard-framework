import { createHmac, timingSafeEqual } from 'node:crypto';
import type { TokenIdentity, TokenServicePort } from '../../application/ports/token-service.port';

interface JwtPayload {
  sub: string;
  username: string;
  iat: number;
  exp: number;
}

export class CryptoTokenService implements TokenServicePort {
  constructor(
    private readonly secret: string,
    private readonly expiresInSeconds: number,
  ) {
    if (!secret || secret.trim() === '') {
      throw new Error('JWT secret must not be empty');
    }
    if (secret.trim().length < 32) throw new Error('JWT secret must contain at least 32 characters');
    if (!Number.isSafeInteger(expiresInSeconds) || expiresInSeconds <= 0 || expiresInSeconds > 2147483647) {
      throw new Error('Invalid JWT expiration');
    }
  }

  getExpiresInSeconds(): number {
    return this.expiresInSeconds;
  }

  sign(identity: TokenIdentity): Promise<string> {
    const now = Math.floor(Date.now() / 1000);
    const payload: JwtPayload = {
      sub: identity.sub,
      username: identity.username,
      iat: now,
      exp: now + this.expiresInSeconds,
    };

    const header = { alg: 'HS256', typ: 'JWT' };
    const encodedHeader = Buffer.from(JSON.stringify(header)).toString('base64url');
    const encodedPayload = Buffer.from(JSON.stringify(payload)).toString('base64url');
    const signature = createHmac('sha256', this.secret)
      .update(`${encodedHeader}.${encodedPayload}`)
      .digest('base64url');

    return Promise.resolve(`${encodedHeader}.${encodedPayload}.${signature}`);
  }

  verify(token: string): Promise<TokenIdentity> {
    if (!token || typeof token !== 'string') {
      return Promise.reject(new Error('Token is missing or not a string'));
    }

    const parts = token.split('.');
    if (parts.length !== 3) {
      return Promise.reject(new Error('Invalid token structure'));
    }

    const encodedHeader = parts[0];
    const encodedPayload = parts[1];
    const signature = parts[2];
    if (!encodedHeader || !encodedPayload || !signature || !parts.every(part => /^[A-Za-z0-9_-]+$/.test(part))) {
      return Promise.reject(new Error('Invalid token structure'));
    }

    // Verify signature
    const expectedSig = createHmac('sha256', this.secret)
      .update(`${encodedHeader}.${encodedPayload}`)
      .digest('base64url');

    const sigBuf = Buffer.from(signature);
    const expBuf = Buffer.from(expectedSig);
    if (sigBuf.length !== expBuf.length || !timingSafeEqual(sigBuf, expBuf)) {
      return Promise.reject(new Error('Invalid token signature'));
    }

    // Parse header and payload
    let payload: Record<string, unknown>;
    try {
      const header: unknown = JSON.parse(Buffer.from(encodedHeader, 'base64url').toString('utf8'));
      const decoded: unknown = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8'));
      if (!isRecord(header) || header.alg !== 'HS256' || header.typ !== 'JWT' ||
          Object.keys(header).some(key => key !== 'alg' && key !== 'typ') || !isRecord(decoded)) {
        throw new Error('Invalid JWT');
      }
      payload = decoded;
    } catch {
      return Promise.reject(new Error('Malformed token payload'));
    }

    const now = Math.floor(Date.now() / 1000);
    if (typeof payload.exp !== 'number' || !Number.isSafeInteger(payload.exp) || payload.exp <= now) {
      return Promise.reject(new Error('Token expired'));
    }

    if (typeof payload.iat !== 'number' || !Number.isSafeInteger(payload.iat) || payload.iat > now ||
        payload.iat < 0 || payload.exp <= payload.iat ||
        (payload.nbf !== undefined && (typeof payload.nbf !== 'number' || !Number.isSafeInteger(payload.nbf) || payload.nbf > now))) {
      return Promise.reject(new Error('Invalid token time claims'));
    }

    if (typeof payload.sub !== 'string' || !payload.sub.trim() ||
        typeof payload.username !== 'string' || !payload.username.trim()) {
      return Promise.reject(new Error('Token payload missing required identity claims'));
    }

    return Promise.resolve({
      sub: payload.sub,
      username: payload.username,
    });
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
