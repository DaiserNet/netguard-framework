import { ConflictException, Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { Environment } from '../../config/environment';
import { PrismaService } from '../../shared/infrastructure/persistence/prisma.service';
import { LoginDto } from './dto/login.dto';
import { RegisterUserDto } from './dto/register-user.dto';
import { AuthResponseDto } from './dto/auth-response.dto';
import { JwtPayload } from './interfaces/jwt-payload.interface';
import { AuthenticatedUser } from './interfaces/authenticated-user.interface';

@Injectable()
export class AuthService {
  private readonly saltRounds = 10;

  constructor(private readonly prisma: PrismaService, private readonly jwtService: JwtService, private readonly config: ConfigService<Environment, true>) {}

  async hashPassword(password: string): Promise<string> {
    // Generacion criptografica de salt y hash unidireccional con bcrypt
    return bcrypt.hash(password, this.saltRounds);
  }

  async comparePasswords(plainText: string, hash: string): Promise<boolean> {
    // Validacion criptografica resistente a timing attacks
    return bcrypt.compare(plainText, hash);
  }

  private resolveRole(username: string): string {
    return username.toLowerCase() === 'admin' ? 'ADMIN' : 'OPERATOR';
  }

  async validateCredentials(username: string, pass: string): Promise<AuthenticatedUser> {
    const user = await this.prisma.user.findUnique({
      where: { username },
    });

    if (!user || !user.isActive) {
      throw new UnauthorizedException({
        statusCode: 401,
        message: 'Credenciales invalidas o cuenta no autorizada',
        error: 'AUTH_CREDENTIALS_INVALID',
      });
    }

    const isMatch = await this.comparePasswords(pass, user.passwordHash);
    if (!isMatch) {
      throw new UnauthorizedException({
        statusCode: 401,
        message: 'Credenciales invalidas o cuenta no autorizada',
        error: 'AUTH_CREDENTIALS_INVALID',
      });
    }

    return {
      id: user.id,
      username: user.username,
      role: this.resolveRole(user.username),
    };
  }

  async login(dto: LoginDto): Promise<AuthResponseDto> {
    const user = await this.validateCredentials(dto.username, dto.password);
    const expiresIn = this.config.get('JWT_EXPIRES_IN', { infer: true }) || '8h';

    const payload: JwtPayload = {
      sub: user.id,
      username: user.username,
      role: user.role,
    };

    // Firma asincrona de JWT conteniendo claims estandarizados
    const access_token = await this.jwtService.signAsync(payload);

    return {
      access_token,
      accessToken: access_token,
      tokenType: 'Bearer',
      expiresIn,
      user,
    };
  }

  async register(dto: RegisterUserDto): Promise<AuthenticatedUser> {
    const existing = await this.prisma.user.findUnique({
      where: { username: dto.username },
    });

    if (existing) {
      throw new ConflictException({
        statusCode: 409,
        message: 'El operador ya existe en el sistema',
        error: 'AUTH_USER_ALREADY_EXISTS',
      });
    }

    const passwordHash = await this.hashPassword(dto.password);
    const created = await this.prisma.user.create({
      data: {
        username: dto.username,
        passwordHash,
        isActive: true,
      },
    });

    return {
      id: created.id,
      username: created.username,
      role: dto.role || this.resolveRole(created.username),
    };
  }

  async validatePayload(payload: JwtPayload): Promise<AuthenticatedUser | null> {
    // Validacion de identidad criptografica sub y verificacion de estado activo
    if (!payload || !payload.sub) {
      return null;
    }

    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
    });

    if (!user || !user.isActive) {
      return null;
    }

    return {
      id: user.id,
      username: user.username,
      role: payload.role || this.resolveRole(user.username),
    };
  }
}
