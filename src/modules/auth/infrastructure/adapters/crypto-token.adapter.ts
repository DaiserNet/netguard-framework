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
    private readonly expiresInSeconds: number = 3600,
  ) {
    if (!secret || secret.trim() === '') {
      throw new Error('JWT secret must not be empty');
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
    if (!encodedHeader || !encodedPayload || !signature) {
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
    let payload: JwtPayload;
    try {
      payload = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8')) as JwtPayload;
    } catch {
      return Promise.reject(new Error('Malformed token payload'));
    }

    const now = Math.floor(Date.now() / 1000);
    if (typeof payload.exp !== 'number' || payload.exp <= now) {
      return Promise.reject(new Error('Token expired'));
    }

    if (!payload.sub || !payload.username) {
      return Promise.reject(new Error('Token payload missing required identity claims'));
    }

    return Promise.resolve({
      sub: payload.sub,
      username: payload.username,
    });
  }
}
