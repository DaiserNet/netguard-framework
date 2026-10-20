import { InvalidCredentialsError, UserInactiveError } from '../domain/errors/auth.errors';
import type { PasswordHasherPort } from './ports/password-hasher.port';
import type { TokenServicePort } from './ports/token-service.port';
import type { UserRepository } from './ports/user.repository';

export interface LoginUserInput {
  username: string;
  password: string;
}

export interface LoginUserResult {
  accessToken: string;
  tokenType: 'Bearer';
  expiresIn: number;
  user: {
    id: string;
    username: string;
  };
}

export class LoginUserUseCase {
  constructor(
    private readonly userRepository: UserRepository,
    private readonly passwordHasher: PasswordHasherPort,
    private readonly tokenService: TokenServicePort,
  ) {}

  async execute(input: LoginUserInput): Promise<LoginUserResult> {
    const user = await this.userRepository.findByUsername(input.username);
    if (!user) {
      throw new InvalidCredentialsError();
    }

    if (!user.isActive) {
      throw new UserInactiveError();
    }

    const isPasswordValid = await this.passwordHasher.compare(input.password, user.passwordHash);
    if (!isPasswordValid) {
      throw new InvalidCredentialsError();
    }

    const accessToken = await this.tokenService.sign({
      sub: user.id,
      username: user.username,
    });

    return {
      accessToken,
      tokenType: 'Bearer',
      expiresIn: this.tokenService.getExpiresInSeconds(),
      user: {
        id: user.id,
        username: user.username,
      },
    };
  }
}
