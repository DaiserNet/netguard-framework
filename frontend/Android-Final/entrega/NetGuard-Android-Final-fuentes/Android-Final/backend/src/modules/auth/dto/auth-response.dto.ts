import { AuthenticatedUser } from '../interfaces/authenticated-user.interface';

export class AuthResponseDto {
  access_token!: string;
  expiresIn!: number | string;
  user!: AuthenticatedUser;
}
