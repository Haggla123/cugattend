import {
  Body,
  Controller,
  Get,
  Ip,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AuthUser, CurrentUser } from '../common/decorators/current-user.decorator';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { CreateStaffDto, StaffReasonDto, UpdateStaffDto } from './dto/staff.dto';
import { StaffService } from './staff.service';

@ApiTags('staff')
@ApiBearerAuth()
@Controller('staff')
export class StaffController {
  constructor(private readonly staff: StaffService) {}

  @Get('meta')
  @RequirePermissions('staff.read', 'users.read')
  getMeta(@CurrentUser() user: AuthUser) {
    return this.staff.getMeta(user);
  }

  @Get()
  @RequirePermissions('staff.read', 'users.read')
  list(
    @Query('search') search?: string,
    @Query('role') role?: string,
    @Query('status') status?: string,
    @Query('invitationState') invitationState?: string,
    @Query('take') take?: string,
    @Query('skip') skip?: string,
  ) {
    return this.staff.list({
      search,
      role,
      status,
      invitationState,
      take: take ? Number(take) : undefined,
      skip: skip ? Number(skip) : undefined,
    });
  }

  @Get(':id')
  @RequirePermissions('staff.read', 'users.read')
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.staff.findOne(id);
  }

  @Get(':id/activity')
  @RequirePermissions('staff.read', 'users.read')
  activity(@Param('id', ParseUUIDPipe) id: string, @Query('take') take?: string) {
    return this.staff.getActivity(id, take ? Number(take) : undefined);
  }

  @Post()
  @RequirePermissions('staff.write', 'users.write')
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateStaffDto, @Ip() ip: string) {
    return this.staff.create(user, dto, ip);
  }

  @Patch(':id')
  @RequirePermissions('staff.write', 'users.write')
  update(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateStaffDto,
    @Ip() ip: string,
  ) {
    return this.staff.update(user, id, dto, ip);
  }

  @Post(':id/invitations')
  @RequirePermissions('staff.write', 'users.write')
  issueInvitation(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Ip() ip: string,
  ) {
    return this.staff.issueInvitation(user, id, ip);
  }

  @Post(':id/suspend')
  @RequirePermissions('staff.write', 'users.write')
  suspend(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: StaffReasonDto,
    @Ip() ip: string,
  ) {
    return this.staff.suspend(user, id, dto?.reason, ip);
  }

  @Post(':id/reactivate')
  @RequirePermissions('staff.write', 'users.write')
  reactivate(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: StaffReasonDto,
    @Ip() ip: string,
  ) {
    return this.staff.reactivate(user, id, dto?.reason, ip);
  }

  @Post(':id/deactivate')
  @RequirePermissions('staff.write', 'users.write')
  deactivate(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: StaffReasonDto,
    @Ip() ip: string,
  ) {
    return this.staff.deactivate(user, id, dto?.reason, ip);
  }

  @Post(':id/password-reset')
  @RequirePermissions('staff.write', 'users.write')
  initiatePasswordReset(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Ip() ip: string,
  ) {
    return this.staff.initiatePasswordReset(user, id, ip);
  }
}
