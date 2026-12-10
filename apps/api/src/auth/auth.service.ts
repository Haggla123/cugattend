import {
  BadRequestException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService, JwtSignOptions } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import * as bcrypt from 'bcryptjs';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../common/decorators/current-user.decorator';
import { randomToken, sha256 } from '../common/utils/crypto';
import { MailService } from '../mail/mail.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  AcceptInvitationDto,
  ForgotPasswordDto,
  LoginDto,
  ResetPasswordDto,
} from './dto/login.dto';

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    private readonly audit: AuditService,
    private readonly mail: MailService,
    private readonly notifications: NotificationsService,
  ) {}

  private maskEmail(email: string): string {
    const [local, domain] = email.split('@');
    if (!local || !domain) return email;
    const prefix = local.slice(0, Math.min(2, local.length));
    return `${prefix}${'*'.repeat(Math.max(2, local.length - prefix.length))}@${domain}`;
  }

  private async resolveLoginUser(rawIdentifier: string) {
    const trimmed = rawIdentifier.trim();
    if (!trimmed) return null;
    const lower = trimmed.toLowerCase();
    const upper = trimmed.toUpperCase();

    const include = {
      role: { include: { permissions: { include: { permission: true } } } },
      student: true,
      lecturer: true,
    } as const;

    if (trimmed.includes('@')) {
      return this.prisma.user.findUnique({ where: { email: lower }, include });
    }

    // Try staffNumber on User or Lecturer
    const byStaff = await this.prisma.user.findFirst({
      where: {
        OR: [
          { staffNumber: { equals: upper, mode: 'insensitive' } },
          { lecturer: { staffNumber: { equals: upper, mode: 'insensitive' } } },
        ],
      },
      include,
    });
    if (byStaff) return byStaff;

    // Try username local-part match on institutional domain
    const byLocal = await this.prisma.user.findMany({
      where: { email: { startsWith: `${lower}@`, mode: 'insensitive' } },
      include,
      take: 2,
    });
    if (byLocal.length === 1) return byLocal[0];

    return null;
  }

  async login(dto: LoginDto, ipAddress?: string) {
    const rawIdentifier = (dto.identifier ?? dto.email ?? '').trim();
    if (!rawIdentifier) {
      throw new BadRequestException('Institutional email or staff ID is required.');
    }

    const user = await this.resolveLoginUser(rawIdentifier);

    if (user && user.status === 'PENDING_ACTIVATION' && !user.passwordHash) {
      throw new UnauthorizedException(
        'Your account is awaiting activation. Open the activation link provided by ICT Directorate to set your password.',
      );
    }

    const valid =
      user?.role.name !== 'STUDENT' &&
      Boolean(user?.passwordHash) &&
      (await bcrypt.compare(dto.password, user!.passwordHash!));
    if (!user || !valid) {
      await this.audit.record({
        actorId: user?.id ?? null,
        action: 'auth.login_failed',
        entityType: 'User',
        entityId: user?.id ?? null,
        ipAddress,
        metadata: { identifier: rawIdentifier },
      });
      throw new UnauthorizedException('Invalid institutional email/staff ID or password.');
    }

    if (user.status === 'SUSPENDED') {
      throw new UnauthorizedException(
        'This account has been suspended. Contact the CUG ICT Directorate.',
      );
    }
    if (user.status === 'DISABLED') {
      throw new UnauthorizedException(
        'This account has been deactivated. Contact the CUG ICT Directorate.',
      );
    }
    if (user.status !== 'ACTIVE') {
      throw new UnauthorizedException('Account is not active.');
    }
    if (user.student && user.student.status !== 'ACTIVE') {
      throw new UnauthorizedException('Student profile is not active.');
    }
    if (user.lecturer && user.lecturer.status !== 'ACTIVE') {
      throw new UnauthorizedException('Lecturer profile is not active.');
    }

    await this.prisma.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
    });

    const expiresIn = dto.rememberMe
      ? (this.config.get<string>('jwt.rememberExpiresIn') ?? '7d')
      : (this.config.get<string>('jwt.expiresIn') ?? '4h');

    const token = await this.signToken(
      user.id,
      user.email,
      user.role.name,
      user.tokenVersion,
      expiresIn,
    );

    await this.audit.record({
      actorId: user.id,
      action: 'auth.login',
      entityType: 'User',
      entityId: user.id,
      ipAddress,
      metadata: { role: user.role.name, rememberMe: Boolean(dto.rememberMe) },
    });

    const displayName =
      user.fullName ||
      (user.lecturer
        ? `${user.lecturer.title ? `${user.lecturer.title}. ` : ''}${user.lecturer.firstName} ${user.lecturer.lastName}`.trim()
        : user.student
          ? `${user.student.firstName} ${user.student.lastName}`.trim()
          : user.email.split('@')[0]);

    return {
      accessToken: token,
      tokenType: 'Bearer',
      expiresIn,
      rememberMe: Boolean(dto.rememberMe),
      user: {
        id: user.id,
        email: user.email,
        fullName: displayName,
        role: user.role.name,
        permissions: user.role.permissions.map((rp) => rp.permission.code),
        studentId: user.student?.id ?? null,
        studentNumber: user.student?.studentNumber ?? null,
        lecturerId: user.lecturer?.id ?? null,
        staffNumber: user.staffNumber ?? user.lecturer?.staffNumber ?? null,
      },
    };
  }

  async logout(user: AuthUser, ipAddress?: string) {
    await this.prisma.user.update({
      where: { id: user.id },
      data: { tokenVersion: { increment: 1 } },
    });
    await this.audit.record({
      actorId: user.id,
      action: 'auth.logout',
      entityType: 'User',
      entityId: user.id,
      ipAddress,
    });
    return { loggedOut: true };
  }

  async signToken(
    userId: string,
    email: string,
    role: string,
    tokenVersion = 0,
    expiresIn?: string,
  ): Promise<string> {
    const options: JwtSignOptions = expiresIn
      ? ({ expiresIn } as JwtSignOptions)
      : {};
    return this.jwt.signAsync({ sub: userId, email, role, tv: tokenVersion }, options);
  }

  // ---- Staff Account Invitation Activation ---------------------------------

  async validateInvitation(rawToken: string) {
    if (!rawToken || rawToken.trim().length < 16) {
      return {
        valid: false,
        state: 'INVALID' as const,
        message: 'Activation token is missing or malformed.',
      };
    }

    const tokenHash = sha256(rawToken.trim());
    const invitation = await this.prisma.staffInvitation.findUnique({
      where: { tokenHash },
      include: {
        user: {
          select: {
            fullName: true,
            email: true,
            status: true,
            role: { select: { name: true, description: true } },
          },
        },
      },
    });

    if (!invitation) {
      return {
        valid: false,
        state: 'INVALID' as const,
        message: 'This activation link is invalid or does not exist.',
      };
    }
    if (invitation.acceptedAt) {
      return {
        valid: false,
        state: 'COMPLETED' as const,
        message: 'This activation link has already been used. Please sign in with your password.',
      };
    }
    if (invitation.revokedAt) {
      return {
        valid: false,
        state: 'REVOKED' as const,
        message: 'This activation link was superseded or revoked by ICT Directorate.',
      };
    }
    if (invitation.user.status === 'DISABLED') {
      return {
        valid: false,
        state: 'REVOKED' as const,
        message: 'This staff account has been deactivated.',
      };
    }
    if (invitation.expiresAt.getTime() <= Date.now()) {
      return {
        valid: false,
        state: 'EXPIRED' as const,
        message:
          'This activation link has expired. Ask the ICT Directorate to send a new invitation.',
      };
    }

    return {
      valid: true,
      state: 'PENDING' as const,
      fullName: invitation.user.fullName ?? 'CUG Staff Member',
      maskedEmail: this.maskEmail(invitation.user.email),
      roleName: invitation.user.role.name,
      expiresAt: invitation.expiresAt,
    };
  }

  async acceptInvitation(dto: AcceptInvitationDto, ipAddress?: string) {
    const tokenHash = sha256(dto.token.trim());
    const invitation = await this.prisma.staffInvitation.findUnique({
      where: { tokenHash },
      include: {
        user: {
          include: {
            role: true,
            lecturer: true,
          },
        },
      },
    });

    if (!invitation) {
      throw new BadRequestException('Invalid activation token.');
    }
    if (invitation.acceptedAt) {
      throw new BadRequestException('This activation invitation has already been used.');
    }
    if (invitation.revokedAt) {
      throw new BadRequestException('This activation invitation has been revoked.');
    }
    if (invitation.expiresAt.getTime() <= Date.now()) {
      throw new BadRequestException(
        'This activation invitation has expired. Request a fresh invitation from ICT Directorate.',
      );
    }
    if (invitation.user.status === 'DISABLED') {
      throw new BadRequestException('This account has been deactivated.');
    }

    const passwordHash = await bcrypt.hash(dto.password, 12);
    const now = new Date();

    const activated = await this.prisma.$transaction(async (tx) => {
      // Atomic single-use check
      const updatedInv = await tx.staffInvitation.updateMany({
        where: { id: invitation.id, acceptedAt: null, revokedAt: null },
        data: { acceptedAt: now },
      });
      if (updatedInv.count === 0) {
        throw new BadRequestException('This activation invitation has already been used.');
      }

      const nextUserStatus =
        invitation.user.status === 'SUSPENDED' ? 'SUSPENDED' : 'ACTIVE';

      const user = await tx.user.update({
        where: { id: invitation.userId },
        data: {
          passwordHash,
          status: nextUserStatus,
          tokenVersion: { increment: 1 },
        },
      });

      if (invitation.user.lecturer && nextUserStatus === 'ACTIVE') {
        await tx.lecturer.update({
          where: { id: invitation.user.lecturer.id },
          data: { status: 'ACTIVE' },
        });
      }

      return user;
    });

    await this.audit.record({
      actorId: activated.id,
      action: 'staff.account_activated',
      entityType: 'StaffInvitation',
      entityId: invitation.id,
      ipAddress,
      metadata: {
        userId: activated.id,
        email: activated.email,
        role: invitation.user.role.name,
      },
    });

    return {
      activated: true,
      email: activated.email,
      role: invitation.user.role.name,
      message: 'Your staff account is now active. Redirecting to sign in.',
    };
  }

  // ---- Password Recovery ---------------------------------------------------

  async forgotPassword(dto: ForgotPasswordDto, ipAddress?: string) {
    const email = dto.email.trim().toLowerCase();
    const genericResponse = {
      accepted: true,
      message:
        'If an active institutional account matches that email address, password reset instructions have been processed.',
    };

    const user = await this.prisma.user.findUnique({
      where: { email },
      include: { role: true },
    });

    if (
      !user ||
      user.status !== 'ACTIVE' ||
      !user.passwordHash ||
      user.role.name === 'STUDENT'
    ) {
      return genericResponse;
    }

    const setting = await this.prisma.systemSetting.findUnique({ where: { id: 'default' } });
    const ttlMinutes =
      setting?.passwordResetExpiryMinutes ??
      this.config.get<number>('staff.passwordResetExpiryMinutes') ??
      30;

    const rawToken = randomToken(32);
    const tokenHash = sha256(rawToken);
    const expiresAt = new Date(Date.now() + ttlMinutes * 60_000);

    await this.prisma.$transaction(async (tx) => {
      await tx.passwordResetToken.updateMany({
        where: { userId: user.id, usedAt: null, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await tx.passwordResetToken.create({
        data: {
          userId: user.id,
          tokenHash,
          expiresAt,
          requestedByIp: ipAddress,
        },
      });
    });

    const delivery = await this.mail.sendPasswordReset({
      to: user.email,
      fullName: user.fullName ?? user.email,
      rawToken,
      expiresAt,
    });

    await this.audit.record({
      actorId: user.id,
      action: 'auth.password_reset_requested',
      entityType: 'User',
      entityId: user.id,
      ipAddress,
      metadata: { emailDelivered: delivery.delivered },
    });

    return genericResponse;
  }

  async validatePasswordReset(rawToken: string) {
    if (!rawToken || rawToken.trim().length < 16) {
      return {
        valid: false,
        state: 'INVALID' as const,
        message: 'Password reset token is missing or invalid.',
      };
    }

    const tokenHash = sha256(rawToken.trim());
    const reset = await this.prisma.passwordResetToken.findUnique({
      where: { tokenHash },
      include: { user: { select: { email: true, status: true } } },
    });

    if (!reset) {
      return {
        valid: false,
        state: 'INVALID' as const,
        message: 'This password reset link is invalid.',
      };
    }
    if (reset.usedAt) {
      return {
        valid: false,
        state: 'USED' as const,
        message: 'This password reset link has already been used.',
      };
    }
    if (reset.revokedAt) {
      return {
        valid: false,
        state: 'REVOKED' as const,
        message: 'This password reset link is no longer active.',
      };
    }
    if (reset.expiresAt.getTime() <= Date.now()) {
      return {
        valid: false,
        state: 'EXPIRED' as const,
        message: 'This password reset link has expired. Request a new reset link.',
      };
    }
    if (reset.user.status !== 'ACTIVE') {
      return {
        valid: false,
        state: 'REVOKED' as const,
        message: 'This account is currently not active.',
      };
    }

    return {
      valid: true,
      state: 'PENDING' as const,
      maskedEmail: this.maskEmail(reset.user.email),
      expiresAt: reset.expiresAt,
    };
  }

  async resetPassword(dto: ResetPasswordDto, ipAddress?: string) {
    const tokenHash = sha256(dto.token.trim());
    const reset = await this.prisma.passwordResetToken.findUnique({
      where: { tokenHash },
      include: { user: true },
    });

    if (!reset) {
      throw new BadRequestException('Invalid password reset token.');
    }
    if (reset.usedAt) {
      throw new BadRequestException('This password reset link has already been used.');
    }
    if (reset.revokedAt) {
      throw new BadRequestException('This password reset link has been revoked.');
    }
    if (reset.expiresAt.getTime() <= Date.now()) {
      throw new BadRequestException('This password reset link has expired.');
    }
    if (reset.user.status !== 'ACTIVE') {
      throw new BadRequestException('Account is not active.');
    }

    const passwordHash = await bcrypt.hash(dto.password, 12);
    const now = new Date();

    await this.prisma.$transaction(async (tx) => {
      const updated = await tx.passwordResetToken.updateMany({
        where: { id: reset.id, usedAt: null, revokedAt: null },
        data: { usedAt: now },
      });
      if (updated.count === 0) {
        throw new BadRequestException('This password reset link has already been used.');
      }
      await tx.passwordResetToken.updateMany({
        where: { userId: reset.userId, usedAt: null, revokedAt: null },
        data: { revokedAt: now },
      });
      await tx.user.update({
        where: { id: reset.userId },
        data: {
          passwordHash,
          tokenVersion: { increment: 1 },
        },
      });
    });

    await this.mail.sendPasswordChangedNotice({
      to: reset.user.email,
      fullName: reset.user.fullName ?? reset.user.email,
    });

    await this.notifications.notify({
      userId: reset.userId,
      type: 'WARNING',
      title: 'Password changed',
      body: 'Your CUG Attend password was reset and all previous active sessions were revoked.',
    });

    await this.audit.record({
      actorId: reset.userId,
      action: 'auth.password_reset_completed',
      entityType: 'User',
      entityId: reset.userId,
      ipAddress,
    });

    return {
      reset: true,
      message: 'Your password has been updated and all existing sessions have been signed out.',
    };
  }
}
