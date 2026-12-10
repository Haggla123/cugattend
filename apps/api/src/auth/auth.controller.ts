import { Body, Controller, Get, Ip, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { AuthService } from './auth.service';
import {
  AcceptInvitationDto,
  ForgotPasswordDto,
  LoginDto,
  ResetPasswordDto,
} from './dto/login.dto';
import { CurrentUser, AuthUser } from '../common/decorators/current-user.decorator';
import { Public } from '../common/decorators/public.decorator';
import { AllowStudentHistoryToken } from '../common/decorators/student-history-token.decorator';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @Throttle({ default: { limit: 15, ttl: 60_000 } })
  @Post('login')
  login(@Body() dto: LoginDto, @Ip() ip: string) {
    return this.auth.login(dto, ip);
  }

  @ApiBearerAuth()
  @Post('logout')
  logout(@CurrentUser() user: AuthUser, @Ip() ip: string) {
    return this.auth.logout(user, ip);
  }

  @ApiBearerAuth()
  @Get('me')
  @AllowStudentHistoryToken()
  me(@CurrentUser() user: AuthUser) {
    return {
      id: user.id,
      email: user.email,
      fullName: user.fullName ?? user.email.split('@')[0],
      staffNumber: user.staffNumber ?? null,
      role: user.roleName,
      permissions: user.permissions,
      status: user.status,
      studentId: user.studentId ?? null,
      lecturerId: user.lecturerId ?? null,
    };
  }

  @Public()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Get('invitations/validate')
  validateInvitation(@Query('token') token: string) {
    return this.auth.validateInvitation(token);
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('invitations/accept')
  acceptInvitation(@Body() dto: AcceptInvitationDto, @Ip() ip: string) {
    return this.auth.acceptInvitation(dto, ip);
  }

  @Public()
  @Throttle({ default: { limit: 8, ttl: 60_000 } })
  @Post('forgot-password')
  forgotPassword(@Body() dto: ForgotPasswordDto, @Ip() ip: string) {
    return this.auth.forgotPassword(dto, ip);
  }

  @Public()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Get('password-reset/validate')
  validatePasswordReset(@Query('token') token: string) {
    return this.auth.validatePasswordReset(token);
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('reset-password')
  resetPassword(@Body() dto: ResetPasswordDto, @Ip() ip: string) {
    return this.auth.resetPassword(dto, ip);
  }
}
