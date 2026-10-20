export interface LoginUserResponse {
  id: string;
  username: string;
}

export interface LoginResponse {
  accessToken: string;
  tokenType: 'Bearer';
  expiresIn: number;
  user: LoginUserResponse;
}
