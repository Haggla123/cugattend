import { Body, Controller, Get, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser, AuthUser } from '../common/decorators/current-user.decorator';
import { Public } from '../common/decorators/public.decorator';
import {
  AuthenticationOptionsDto,
  AuthenticationVerifyDto,
  RegistrationOptionsByCodeDto,
  RegistrationOptionsDto,
  RegistrationVerifyByCodeDto,
  RegistrationVerifyDto,
} from './dto/webauthn.dto';
import { WebauthnService } from './webauthn.service';
import { PrismaService } from '../prisma/prisma.service';

@ApiTags('webauthn')
@ApiBearerAuth()
@Controller('webauthn')
export class WebauthnController {
  constructor(
    private readonly webauthn: WebauthnService,
    private readonly prisma: PrismaService,
  ) {}

  @Post('register/options')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  registrationOptions(@CurrentUser() user: AuthUser, @Body() dto: RegistrationOptionsDto) {
    return this.webauthn.registrationOptions(user, dto.authorizationCode);
  }

  @Post('register/verify')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  verifyRegistration(@CurrentUser() user: AuthUser, @Body() dto: RegistrationVerifyDto) {
    return this.webauthn.verifyRegistration(user, dto.response, {
      platform: dto.platform,
      deviceLabel: dto.deviceLabel,
      userAgent: dto.userAgent,
    });
  }

  /** Single-use ICT authorisation code flow for student smartphones without prior password login. */
  @Public()
  @Post('register/by-code/options')
  @Throttle({ default: { limit: 15, ttl: 60_000 } })
  registrationOptionsByCode(@Body() dto: RegistrationOptionsByCodeDto) {
    return this.webauthn.registrationOptionsByCode(dto.studentNumber, dto.authorizationCode);
  }

  @Public()
  @Post('register/by-code/verify')
  @Throttle({ default: { limit: 15, ttl: 60_000 } })
  verifyRegistrationByCode(@Body() dto: RegistrationVerifyByCodeDto) {
    return this.webauthn.verifyRegistrationByCode(dto.studentNumber, dto.response, {
      platform: dto.platform,
      deviceLabel: dto.deviceLabel,
      userAgent: dto.userAgent,
    });
  }

  @Post('authenticate/options')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  authenticationOptions(@CurrentUser() user: AuthUser, @Body() dto: AuthenticationOptionsDto) {
    return this.webauthn.authenticationOptions(user, dto.credentialId);
  }

  @Get('status')
  async status(@CurrentUser() user: AuthUser) {
    const student = await this.prisma.student.findUnique({
      where: { userId: user.id },
      include: {
        devices: {
          include: { credential: { select: { credentialId: true, status: true, lastUsedAt: true } } },
          orderBy: { createdAt: 'desc' },
        },
      },
    });
    return {
      hasStudentProfile: !!student,
      devices: student?.devices ?? [],
    };
  }

  @Post('authenticate/verify')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  verifyAuthentication(@CurrentUser() user: AuthUser, @Body() dto: AuthenticationVerifyDto) {
    return this.webauthn.verifyAuthentication(user, dto.response);
  }
}
