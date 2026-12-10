import { IsObject, IsOptional, IsString } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import type {
  AuthenticationResponseJSON,
  RegistrationResponseJSON,
} from '@simplewebauthn/server';

export class RegistrationOptionsDto {
  @ApiProperty({ description: 'Single-use device binding authorisation code from ICT' })
  @IsString()
  authorizationCode: string;

  @ApiPropertyOptional({ description: 'Device platform hint, e.g. Android, iOS' })
  @IsOptional()
  @IsString()
  platform?: string;
}

export class RegistrationOptionsByCodeDto extends RegistrationOptionsDto {
  @ApiProperty({ description: 'Student index number, e.g. CUG/23/0418' })
  @IsString()
  studentNumber: string;
}

export class RegistrationVerifyDto {
  @ApiProperty({ type: Object, description: 'RegistrationResponseJSON from @simplewebauthn/browser' })
  @IsObject()
  response: RegistrationResponseJSON;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  platform?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  deviceLabel?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  userAgent?: string;
}

export class RegistrationVerifyByCodeDto extends RegistrationVerifyDto {
  @ApiProperty({ description: 'Student index number, e.g. CUG/23/0418' })
  @IsString()
  studentNumber: string;
}

export class AuthenticationOptionsDto {
  @ApiPropertyOptional({ description: 'Restrict to a specific credential (default: all active)' })
  @IsOptional()
  @IsString()
  credentialId?: string;
}

export class AuthenticationVerifyDto {
  @ApiProperty({ type: Object, description: 'AuthenticationResponseJSON from @simplewebauthn/browser' })
  @IsObject()
  response: AuthenticationResponseJSON;
}
