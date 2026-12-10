import {
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, IsUUID, MinLength } from 'class-validator';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { CurrentUser, AuthUser } from '../common/decorators/current-user.decorator';
import { DevicesService } from './devices.service';
import { PrismaService } from '../prisma/prisma.service';

class CreateAuthorizationDto {
  @IsUUID() studentId: string;
}

class ReplacementRequestDto {
  @IsIn(['NORMAL', 'LOST_COMPROMISED']) type: 'NORMAL' | 'LOST_COMPROMISED';
  @IsString() @MinLength(5) reason: string;
  @IsOptional() @IsUUID() oldDeviceId?: string;
}

class InPersonReplacementDto extends ReplacementRequestDto {
  @IsUUID() studentId: string;
}

class ReviewDto {
  @IsOptional() @IsString() note?: string;
}

class EmergencyRevokeDto {
  @IsString() @MinLength(5) reason: string;
}

@ApiTags('devices')
@ApiBearerAuth()
@Controller('devices')
export class DevicesController {
  constructor(
    private readonly devices: DevicesService,
    private readonly prisma: PrismaService,
  ) {}

  @Post('authorizations')
  @RequirePermissions('devices.manage')
  createAuthorization(@CurrentUser() user: AuthUser, @Body() dto: CreateAuthorizationDto) {
    return this.devices.createAuthorization(dto.studentId, user.id);
  }

  @Get('authorizations')
  @RequirePermissions('devices.read')
  listAuthorizations(@Query('studentId') studentId?: string) {
    return this.devices.listAuthorizations(studentId);
  }

  @Get()
  @RequirePermissions('devices.read')
  listDevices(
    @Query('studentId') studentId?: string,
    @Query('status') status?: string,
    @Query('take') take?: string,
  ) {
    return this.devices.listDevices({
      studentId,
      status,
      take: take ? Number(take) : undefined,
    });
  }

  @Get('mine')
  async myDevices(@CurrentUser() user: AuthUser) {
    const student = await this.prisma.student.findUnique({ where: { userId: user.id } });
    if (!student) return [];
    return this.devices.myDevices(student.id);
  }

  @Post('replacement-requests')
  async requestReplacement(@CurrentUser() user: AuthUser, @Body() dto: ReplacementRequestDto) {
    const student = await this.requireStudent(user);
    return this.devices.requestReplacement({
      studentId: student.id,
      type: dto.type,
      reason: dto.reason,
      oldDeviceId: dto.oldDeviceId,
      channel: 'ONLINE',
    });
  }

  @Post('replacement-requests/in-person')
  @RequirePermissions('devices.manage')
  inPersonReplacement(@CurrentUser() user: AuthUser, @Body() dto: InPersonReplacementDto) {
    return this.devices.requestReplacement({
      studentId: dto.studentId,
      type: dto.type,
      reason: dto.reason,
      oldDeviceId: dto.oldDeviceId,
      channel: 'IN_PERSON',
      requestedById: user.id,
    });
  }

  @Get('replacement-requests')
  async listReplacements(
    @CurrentUser() user: AuthUser,
    @Query('status') status?: string,
  ) {
    if (user.permissions.includes('devices.manage') || user.permissions.includes('devices.read')) {
      return this.devices.listReplacementRequests({ status });
    }
    const student = await this.prisma.student.findUnique({ where: { userId: user.id } });
    if (!student) return [];
    return this.devices.listReplacementRequests({ status, studentId: student.id });
  }

  @Post('replacement-requests/:id/approve')
  @RequirePermissions('devices.manage')
  approve(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReviewDto,
  ) {
    return this.devices.approveReplacement(id, user.id, dto.note);
  }

  @Post('replacement-requests/:id/reject')
  @RequirePermissions('devices.manage')
  reject(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReviewDto,
  ) {
    return this.devices.rejectReplacement(id, user.id, dto.note);
  }

  @Post('replacement-requests/:id/cancel')
  async cancel(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    const student = await this.requireStudent(user);
    return this.devices.cancelReplacement(id, student.id, user.id);
  }

  @Post(':id/emergency-revoke')
  @RequirePermissions('devices.manage')
  emergencyRevoke(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: EmergencyRevokeDto,
  ) {
    return this.devices.emergencyRevoke(id, user.id, dto.reason);
  }

  private async requireStudent(user: AuthUser) {
    const student = await this.prisma.student.findUnique({ where: { userId: user.id } });
    if (!student) throw new NotFoundException('No student profile for this account');
    return student;
  }
}
