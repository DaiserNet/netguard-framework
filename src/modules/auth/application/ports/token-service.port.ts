export const TOKEN_SERVICE_PORT = Symbol('TokenServicePort');

export interface TokenIdentity {
  sub: string;
  username: string;
}

export interface TokenServicePort {
  sign(identity: TokenIdentity): Promise<string>;
  verify(token: string): Promise<TokenIdentity>;
  getExpiresInSeconds(): number;
}
