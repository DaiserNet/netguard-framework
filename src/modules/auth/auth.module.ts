import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { Environment, parseDurationToSeconds } from '../../config/environment';
import { PrismaModule } from '../../shared/infrastructure/persistence/prisma.module';
import { USER_REPOSITORY, type UserRepository } from './application/ports/user.repository';
import { PASSWORD_HASHER_PORT, type PasswordHasherPort } from './application/ports/password-hasher.port';
import { TOKEN_SERVICE_PORT, type TokenServicePort } from './application/ports/token-service.port';
import { LoginUserUseCase } from './application/login-user.use-case';
import { CryptoPasswordHasher } from './infrastructure/adapters/crypto-password-hasher.adapter';
import { CryptoTokenService } from './infrastructure/adapters/crypto-token.adapter';
import { PrismaUserRepository } from './infrastructure/persistence/prisma-user.repository';
import { AuthController } from './infrastructure/http/auth.controller';
import { JwtAuthGuard } from './infrastructure/guards/jwt-auth.guard';

@Module({
  imports: [PrismaModule],
  controllers: [AuthController],
  providers: [
    {
      provide: USER_REPOSITORY,
      useClass: PrismaUserRepository,
    },
    {
      provide: PASSWORD_HASHER_PORT,
      useClass: CryptoPasswordHasher,
    },
    {
      provide: TOKEN_SERVICE_PORT,
      useFactory: (config: ConfigService<Environment, true>): TokenServicePort => {
        const secret = config.get('JWT_SECRET', { infer: true });
        const rawExpiresIn = config.get('JWT_EXPIRES_IN', { infer: true });
        const expiresInSeconds = parseDurationToSeconds(rawExpiresIn);
        return new CryptoTokenService(secret, expiresInSeconds);
      },
      inject: [ConfigService],
    },
    {
      provide: LoginUserUseCase,
      useFactory: (
        users: UserRepository,
        hasher: PasswordHasherPort,
        tokens: TokenServicePort,
      ): LoginUserUseCase => new LoginUserUseCase(users, hasher, tokens),
      inject: [USER_REPOSITORY, PASSWORD_HASHER_PORT, TOKEN_SERVICE_PORT],
    },
    JwtAuthGuard,
    {
      provide: APP_GUARD,
      useExisting: JwtAuthGuard,
    },
  ],
  exports: [
    USER_REPOSITORY,
    PASSWORD_HASHER_PORT,
    TOKEN_SERVICE_PORT,
    LoginUserUseCase,
    JwtAuthGuard,
  ],
})
export class AuthModule {}
