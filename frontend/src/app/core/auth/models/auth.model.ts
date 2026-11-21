export interface LoginRequest {
  readonly username: string;
  readonly password: string;
}

export interface AuthUser {
  readonly id: string;
  readonly username: string;
}

export interface LoginResponse {
  readonly accessToken: string;
  readonly access_token?: string;
  readonly tokenType: string;
  readonly expiresIn: number | string;
  readonly user: AuthUser;
}

export interface AuthState {
  readonly user: AuthUser | null;
  readonly token: string | null;
  readonly isAuthenticated: boolean;
}
