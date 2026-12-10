import { Body, Controller, Get, Patch } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsBoolean, IsInt, IsOptional, IsString, Max, Min } from 'class-validator';
import { CurrentUser, AuthUser } from '../common/decorators/current-user.decorator';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';

export class UpdateSettingsDto {
  @IsOptional() @IsInt() @Min(10) @Max(300) defaultQrRefreshSeconds?: number;
  @IsOptional() @IsInt() @Min(15) @Max(500) defaultGeoRadiusMeters?: number;
  @IsOptional() @IsInt() @Min(1) @Max(120) defaultLateAfterMinutes?: number;
  @IsOptional() @IsInt() @Min(1) @Max(10) semesterReplacementLimit?: number;
  @IsOptional() @IsBoolean() enforceWebAuthnPasskey?: boolean;
  @IsOptional() @IsInt() @Min(1) @Max(100) examEligibilityThresholdPct?: number;
  @IsOptional() @IsString() activeSemester?: string;
  @IsOptional() @IsInt() @Min(1) @Max(720) staffInvitationExpiryHours?: number;
  @IsOptional() @IsInt() @Min(5) @Max(240) passwordResetExpiryMinutes?: number;
}

@ApiTags('settings')
@ApiBearerAuth()
@Controller('settings')
export class SettingsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  @RequirePermissions('reports.read')
  async getSettings() {
    return this.prisma.systemSetting.upsert({
      where: { id: 'default' },
      update: {},
      create: { id: 'default' },
    });
  }

  @Patch()
  @RequirePermissions('devices.manage')
  async updateSettings(@CurrentUser() user: AuthUser, @Body() dto: UpdateSettingsDto) {
    const updated = await this.prisma.systemSetting.upsert({
      where: { id: 'default' },
      update: { ...dto, updatedById: user.id },
      create: { id: 'default', ...dto, updatedById: user.id },
    });
    await this.audit.record({
      actorId: user.id,
      action: 'settings.updated',
      entityType: 'SystemSetting',
      entityId: 'default',
      metadata: { ...dto },
    });
    return updated;
  }
}
