import { AuthenticatedUser } from '../interfaces/authenticated-user.interface';

export class AuthResponseDto {
  access_token!: string;
  accessToken?: string;
  tokenType?: string;
  expiresIn!: number | string;
  user!: AuthenticatedUser;
}
