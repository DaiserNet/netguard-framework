import {
  Body,
  Controller,
  Header,
  HttpCode,
  HttpStatus,
  InternalServerErrorException,
  Post,
  UnauthorizedException,
} from '@nestjs/common';
import { LoginUserUseCase } from '../../application/login-user.use-case';
import { InvalidCredentialsError, UserInactiveError } from '../../domain/errors/auth.errors';
import { Public } from '../decorators/public.decorator';
import { LoginDto } from './dto/login.dto';
import type { LoginResponse } from './dto/login.response';

@Controller('auth')
export class AuthController {
  constructor(private readonly loginUser: LoginUserUseCase) {}

  @Public()
  @Post('login')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  async login(@Body() input: LoginDto): Promise<LoginResponse> {
    try {
      const result = await this.loginUser.execute({
        username: input.username,
        password: input.password,
      });

      return {
        accessToken: result.accessToken,
        tokenType: result.tokenType,
        expiresIn: result.expiresIn,
        user: {
          id: result.user.id,
          username: result.user.username,
        },
      };
    } catch (error) {
      if (error instanceof InvalidCredentialsError || error instanceof UserInactiveError) {
        throw new UnauthorizedException('Invalid credentials');
      }
      // External adapter errors may contain credentials; do not forward or log them.
      throw new InternalServerErrorException();
    }
  }
}
