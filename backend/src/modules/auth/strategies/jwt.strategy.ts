import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { Environment } from '../../../config/environment';
import { JwtPayload } from '../interfaces/jwt-payload.interface';
import { AuthenticatedUser } from '../interfaces/authenticated-user.interface';
import { AuthService } from '../auth.service';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(private readonly authService: AuthService, private readonly config: ConfigService<Environment, true>) { super({ jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(), ignoreExpiration: false, secretOrKey: config.get('JWT_SECRET', { infer: true }) }); }

  async validate(payload: JwtPayload): Promise<AuthenticatedUser> {
    // Verificacion de integridad de sesion activa contra base de datos
    const user = await this.authService.validatePayload(payload);
    if (!user) {
      throw new UnauthorizedException({
        statusCode: 401,
        message: 'Token invalido o cuenta de operador revocada',
        error: 'AUTH_TOKEN_REVOKED',
      });
    }
    return user;
  }
}
