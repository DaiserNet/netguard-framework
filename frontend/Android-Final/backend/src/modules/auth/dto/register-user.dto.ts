import { Transform } from 'class-transformer';
import { IsIn, IsNotEmpty, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

export class RegisterUserDto {
  @Transform(({ value, obj }: { value: unknown; obj: Record<string, unknown> }) => {
    const raw = typeof value === 'string' ? value : typeof obj?.email === 'string' ? obj.email : value;
    return typeof raw === 'string' ? raw.trim().toLowerCase() : raw;
  })
  @IsString({ message: 'El nombre de usuario debe ser una cadena de texto' })
  @IsNotEmpty({ message: 'El nombre de usuario es requerido' })
  @MaxLength(50, { message: 'El nombre de usuario no puede exceder 50 caracteres' })
  username!: string;

  @IsString({ message: 'La contrasena debe ser una cadena de texto' })
  @IsNotEmpty({ message: 'La contrasena es requerida' })
  @MinLength(8, { message: 'La contrasena debe contener al menos 8 caracteres' })
  password!: string;

  @IsOptional()
  @IsString({ message: 'El rol debe ser una cadena de texto' })
  @IsIn(['ADMIN', 'OPERATOR', 'VIEWER'], { message: 'El rol debe ser ADMIN, OPERATOR o VIEWER' })
  role?: string;
}
