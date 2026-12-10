import {
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  Min,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class CreateSessionDto {
  @ApiProperty() @IsUUID() courseId: string;
  @ApiPropertyOptional() @IsOptional() @IsString() semester?: string;
  @ApiPropertyOptional({ description: 'Lecturer user id (admin only; defaults to caller)' })
  @IsOptional() @IsUUID() lecturerId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() venueId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() title?: string;
  @ApiProperty() @IsDateString() scheduledStart: string;
  @ApiProperty() @IsDateString() scheduledEnd: string;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(10) @Max(300) qrRefreshSeconds?: number;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(0) @Max(120) lateAfterMinutes?: number;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() requirePasskey?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() requireLocation?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() requireSelfie?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() allowManualVerification?: boolean;
  @ApiPropertyOptional({ description: 'Optional: immediately open session and issue first QR token' })
  @IsOptional() @IsBoolean() openImmediately?: boolean;
}

export class UpdateSessionDto {
  @ApiPropertyOptional() @IsOptional() @IsUUID() venueId?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsString() title?: string;
  @ApiPropertyOptional() @IsOptional() @IsDateString() scheduledStart?: string;
  @ApiPropertyOptional() @IsOptional() @IsDateString() scheduledEnd?: string;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(10) @Max(300) qrRefreshSeconds?: number;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(0) @Max(120) lateAfterMinutes?: number;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() requirePasskey?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() requireLocation?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() requireSelfie?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() allowManualVerification?: boolean;
}

export class IssueQrDto {
  @ApiPropertyOptional({ description: 'Optional short-lived TTL in seconds for rotating projector QR' })
  @IsOptional() @IsInt() @Min(15) @Max(7200) ttlSeconds?: number;
}

export class CorrectRecordDto {
  @ApiProperty({ enum: ['PRESENT', 'LATE', 'ABSENT', 'EXCUSED'] })
  @IsIn(['PRESENT', 'LATE', 'ABSENT', 'EXCUSED'])
  status: 'PRESENT' | 'LATE' | 'ABSENT' | 'EXCUSED';

  @ApiProperty({ description: 'Authorised reason for the manual correction' })
  @IsString()
  reason: string;
}

export class CheckInDto {
  @ApiProperty({ type: Object, description: 'AuthenticationResponseJSON from the WebAuthn assertion' })
  @IsObject()
  response: Record<string, unknown>;

  @ApiPropertyOptional({ type: Object })
  @IsOptional()
  @IsObject()
  location?: {
    latitude?: number;
    longitude?: number;
    accuracyMeters?: number;
  };

  @ApiPropertyOptional({ type: Object })
  @IsOptional()
  @IsObject()
  selfie?: {
    dataBase64: string;
    mimeType: string;
    capturedAt?: string;
  };
}

export class StudentEligibilityDto {
  @ApiProperty({ description: 'University student ID / index number, e.g. CUG/23/0418' })
  @IsString()
  studentNumber: string;
}

export class StudentHistoryAccessDto extends StudentEligibilityDto {}

export class VerifyStudentHistoryAccessDto extends StudentHistoryAccessDto {
  @ApiProperty({ type: Object, description: 'AuthenticationResponseJSON from the student’s registered WebAuthn credential' })
  @IsObject()
  response: Record<string, unknown>;
}

export class QrFirstTimeRegisterVerifyDto {
  @ApiProperty({ description: 'University student ID / index number' })
  @IsString()
  studentNumber: string;

  @ApiProperty({ type: Object, description: 'RegistrationResponseJSON from @simplewebauthn/browser' })
  @IsObject()
  response: Record<string, unknown>;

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

export class QrSubmitCheckInDto {
  @ApiProperty({ description: 'University student ID / index number' })
  @IsString()
  studentNumber: string;

  @ApiPropertyOptional({ type: Object, description: 'AuthenticationResponseJSON from @simplewebauthn/browser' })
  @IsOptional()
  @IsObject()
  response?: Record<string, unknown>;

  @ApiPropertyOptional({ description: 'Single-use binding proof token issued after first-time registration in this session' })
  @IsOptional()
  @IsString()
  bindingProofToken?: string;

  @ApiPropertyOptional({ type: Object })
  @IsOptional()
  @IsObject()
  location?: {
    latitude?: number;
    longitude?: number;
    accuracyMeters?: number;
  };

  @ApiPropertyOptional({ type: Object })
  @IsOptional()
  @IsObject()
  selfie?: {
    dataBase64: string;
    mimeType: string;
    capturedAt?: string;
  };

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  requestManualVerification?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  manualVerificationNote?: string;

  @ApiPropertyOptional({ description: 'Development/test only simulated venue-center location' })
  @IsOptional()
  @IsBoolean()
  useTestLocation?: boolean;
}

export class AttemptReviewDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  note?: string;
}
