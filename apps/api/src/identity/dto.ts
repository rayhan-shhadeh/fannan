import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsEmail, IsString, Length, Matches, MaxLength, ValidateIf } from 'class-validator';
import { PASSWORD_MAX, PASSWORD_MIN, REFRESH_PATTERN } from './policy.js';
import type { Capability } from '../generated/prisma/client.js';

const validUnicode = /^[^\uD800-\uDFFF]+$/u;

class EmailDto {
  @ApiProperty({ type: String, format: 'email', maxLength: 254 })
  @Transform(({ value }: { value: unknown }) => typeof value === 'string' ? value.trim().toLowerCase() : value)
  @IsEmail({ allow_utf8_local_part: false })
  @Matches(/^[\x21-\x7e]+$/)
  @MaxLength(254)
  email!: string;
}

export class LoginDto extends EmailDto {
  @ApiProperty({ type: String, format: 'password', maxLength: PASSWORD_MAX })
  @IsString()
  @Length(1, PASSWORD_MAX)
  @Matches(validUnicode)
  password!: string;
}

export class RegisterDto extends EmailDto {
  @ApiProperty({ type: String, format: 'password', minLength: PASSWORD_MIN, maxLength: PASSWORD_MAX })
  @IsString()
  @Length(PASSWORD_MIN, PASSWORD_MAX)
  @Matches(validUnicode)
  password!: string;

  @ApiProperty({ type: String, minLength: 1, maxLength: 255 })
  @Transform(({ value }: { value: unknown }) => typeof value === 'string' ? value.trim() : value)
  @IsString()
  @Length(1, 255)
  @Matches(validUnicode)
  displayName!: string;
}

export class RefreshDto {
  @ApiPropertyOptional({ type: String, description: 'Required for mobile. Web sends the HttpOnly cookie.' })
  @ValidateIf((_, value: unknown) => value !== undefined)
  @IsString()
  @Matches(REFRESH_PATTERN)
  refreshToken?: string;
}

class SessionUserDto {
  @ApiProperty({ type: String }) id!: string;
  @ApiProperty({ enum: ['customer', 'artist', 'admin'], isArray: true }) roles!: Capability[];
}

export class SessionDto {
  @ApiProperty({ type: String }) accessToken!: string;
  @ApiProperty({ type: Number, maximum: 900 }) expiresIn!: number;
  @ApiPropertyOptional({ type: String, description: 'Mobile only.' }) refreshToken?: string;
  @ApiProperty({ type: SessionUserDto }) user!: SessionUserDto;
}

export class SelfProfileDto {
  @ApiProperty({ type: String }) id!: string;
  @ApiProperty({ type: String }) displayName!: string;
  @ApiProperty({ type: String, nullable: true }) bio!: string | null;
  @ApiProperty({ type: String, nullable: true }) avatarMediaId!: null;
  @ApiProperty({ type: String, enum: ['ar', 'en'], nullable: true }) locale!: string | null;
  @ApiProperty({ type: String, nullable: true }) timezone!: string | null;
  @ApiProperty({ enum: ['customer', 'artist', 'admin'], isArray: true }) roles!: Capability[];
}
