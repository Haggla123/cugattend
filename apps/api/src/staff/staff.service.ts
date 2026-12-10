import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma, UserStatus } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../common/decorators/current-user.decorator';
import { randomToken, sha256 } from '../common/utils/crypto';
import { MailService } from '../mail/mail.service';
import { PrismaService } from '../prisma/prisma.service';
import { CreateStaffDto, UpdateStaffDto } from './dto/staff.dto';

export type InvitationComputedStatus =
  | 'PENDING'
  | 'EXPIRED'
  | 'COMPLETED'
  | 'REVOKED'
  | 'NONE';

const ADMIN_ROLE_NAMES = new Set(['ADMIN', 'ICT_ADMIN']);

@Injectable()
export class StaffService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly mail: MailService,
    private readonly config: ConfigService,
  ) {}

  private splitFullName(fullName: string): { firstName: string; lastName: string } {
    const cleaned = fullName.trim().replace(/\s+/g, ' ');
    const parts = cleaned.split(' ');
    if (parts.length === 1) {
      return { firstName: parts[0], lastName: 'Staff' };
    }
    return {
      firstName: parts[0],
      lastName: parts.slice(1).join(' '),
    };
  }

  private assertRoleAssignmentAllowed(actor: AuthUser, targetRoleName: string) {
    const normalized = targetRoleName.trim().toUpperCase();
    if (normalized === 'STUDENT') {
      throw new BadRequestException('Student accounts cannot be provisioned as staff.');
    }
    if (normalized === 'ADMIN') {
      const canAssignSuper =
        actor.roleName === 'ADMIN' || actor.permissions.includes('roles.write');
      if (!canAssignSuper) {
        throw new ForbiddenException(
          'Only Super Administrators with roles.write permission may assign the ADMIN role.',
        );
      }
      return;
    }
    if (ADMIN_ROLE_NAMES.has(normalized) || normalized.includes('ADMIN')) {
      const canAssignAdmin =
        actor.roleName === 'ADMIN' ||
        actor.permissions.includes('staff.admin.manage') ||
        actor.permissions.includes('roles.write');
      if (!canAssignAdmin) {
        throw new ForbiddenException(
          'Requires staff.admin.manage permission to create or assign administrator roles.',
        );
      }
    }
  }

  private computeInvitationStatus(
    user: { status: UserStatus; passwordHash: string | null },
    latestInvitation?: {
      acceptedAt: Date | null;
      revokedAt: Date | null;
      expiresAt: Date;
    } | null,
  ): InvitationComputedStatus {
    if (latestInvitation?.acceptedAt) return 'COMPLETED';
    if (user.status === 'ACTIVE' && user.passwordHash) return 'COMPLETED';
    if (!latestInvitation) return 'NONE';
    if (latestInvitation.revokedAt) return 'REVOKED';
    if (latestInvitation.expiresAt.getTime() <= Date.now()) return 'EXPIRED';
    return 'PENDING';
  }

  private async getInvitationExpiryHours(): Promise<number> {
    const setting = await this.prisma.systemSetting.findUnique({ where: { id: 'default' } });
    return (
      setting?.staffInvitationExpiryHours ??
      this.config.get<number>('staff.invitationExpiryHours') ??
      72
    );
  }

  private formatStaffRow(user: {
    id: string;
    email: string;
    fullName: string | null;
    staffNumber: string | null;
    title: string | null;
    status: UserStatus;
    passwordHash: string | null;
    lastLoginAt: Date | null;
    createdAt: Date;
    updatedAt: Date;
    role: { id: string; name: string; description: string | null };
    department: { id: string; code: string; name: string } | null;
    lecturer: {
      id: string;
      staffNumber: string;
      firstName: string;
      lastName: string;
      title: string | null;
      status: string;
      department: { id: string; code: string; name: string } | null;
      courses: Array<{ id: string; code: string; title: string; section: string | null }>;
    } | null;
    staffInvitations: Array<{
      id: string;
      email: string;
      expiresAt: Date;
      acceptedAt: Date | null;
      revokedAt: Date | null;
      deliveryStatus: string;
      deliveryNote: string | null;
      createdAt: Date;
      invitedBy: { id: string; email: string; fullName: string | null } | null;
    }>;
  }) {
    const latestInvitation = user.staffInvitations[0] ?? null;
    const invitationStatus = this.computeInvitationStatus(user, latestInvitation);
    const derivedName =
      user.fullName ||
      (user.lecturer
        ? `${user.lecturer.firstName} ${user.lecturer.lastName}`.trim()
        : user.email.split('@')[0]);
    const derivedStaffNumber = user.staffNumber || user.lecturer?.staffNumber || null;
    const derivedDepartment = user.department || user.lecturer?.department || null;

    return {
      id: user.id,
      email: user.email,
      fullName: derivedName,
      staffNumber: derivedStaffNumber,
      title: user.title ?? user.lecturer?.title ?? null,
      status: user.status,
      hasPassword: Boolean(user.passwordHash),
      role: user.role,
      department: derivedDepartment,
      lecturerId: user.lecturer?.id ?? null,
      courses: user.lecturer?.courses ?? [],
      invitationStatus,
      latestInvitation: latestInvitation
        ? {
            id: latestInvitation.id,
            expiresAt: latestInvitation.expiresAt,
            acceptedAt: latestInvitation.acceptedAt,
            revokedAt: latestInvitation.revokedAt,
            deliveryStatus: latestInvitation.deliveryStatus,
            deliveryNote: latestInvitation.deliveryNote,
            createdAt: latestInvitation.createdAt,
            invitedBy: latestInvitation.invitedBy,
          }
        : null,
      lastLoginAt: user.lastLoginAt,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
    };
  }

  async getMeta(actor: AuthUser) {
    const [roles, departments, courses, setting] = await Promise.all([
      this.prisma.role.findMany({
        where: { name: { not: 'STUDENT' } },
        orderBy: { name: 'asc' },
      }),
      this.prisma.department.findMany({ orderBy: { name: 'asc' } }),
      this.prisma.course.findMany({
        include: {
          lecturer: { select: { id: true, staffNumber: true, firstName: true, lastName: true } },
        },
        orderBy: { code: 'asc' },
      }),
      this.prisma.systemSetting.findUnique({ where: { id: 'default' } }),
    ]);

    const canAssignAdminRole =
      actor.roleName === 'ADMIN' ||
      actor.permissions.includes('staff.admin.manage') ||
      actor.permissions.includes('roles.write');
    const canAssignSuperAdminRole =
      actor.roleName === 'ADMIN' || actor.permissions.includes('roles.write');

    return {
      roles: roles.map((r) => ({
        id: r.id,
        name: r.name,
        description: r.description,
        assignable:
          r.name === 'ADMIN'
            ? canAssignSuperAdminRole
            : ADMIN_ROLE_NAMES.has(r.name)
              ? canAssignAdminRole
              : true,
      })),
      departments,
      courses,
      mailStatus: this.mail.getStatus(),
      invitationExpiryHours:
        setting?.staffInvitationExpiryHours ??
        this.config.get<number>('staff.invitationExpiryHours') ??
        72,
      passwordResetExpiryMinutes:
        setting?.passwordResetExpiryMinutes ??
        this.config.get<number>('staff.passwordResetExpiryMinutes') ??
        30,
      permissions: {
        canCreateStaff:
          actor.permissions.includes('staff.write') || actor.permissions.includes('users.write'),
        canAssignAdminRole,
        canAssignSuperAdminRole,
      },
    };
  }

  async list(query: {
    search?: string;
    role?: string;
    status?: string;
    invitationState?: string;
    take?: number;
    skip?: number;
  }) {
    const take = Math.min(query.take ?? 100, 300);
    const skip = query.skip ?? 0;

    const where: Prisma.UserWhereInput = {
      role: { name: { not: 'STUDENT' } },
      ...(query.role ? { role: { name: query.role.toUpperCase() } } : {}),
      ...(query.status ? { status: query.status as UserStatus } : {}),
      ...(query.search?.trim()
        ? {
            OR: [
              { email: { contains: query.search.trim(), mode: 'insensitive' } },
              { fullName: { contains: query.search.trim(), mode: 'insensitive' } },
              { staffNumber: { contains: query.search.trim(), mode: 'insensitive' } },
              {
                lecturer: {
                  OR: [
                    { firstName: { contains: query.search.trim(), mode: 'insensitive' } },
                    { lastName: { contains: query.search.trim(), mode: 'insensitive' } },
                    { staffNumber: { contains: query.search.trim(), mode: 'insensitive' } },
                  ],
                },
              },
            ],
          }
        : {}),
    };

    const users = await this.prisma.user.findMany({
      where,
      include: {
        role: { select: { id: true, name: true, description: true } },
        department: { select: { id: true, code: true, name: true } },
        lecturer: {
          include: {
            department: { select: { id: true, code: true, name: true } },
            courses: {
              select: { id: true, code: true, title: true, section: true },
              orderBy: { code: 'asc' },
            },
          },
        },
        staffInvitations: {
          orderBy: { createdAt: 'desc' },
          take: 1,
          include: {
            invitedBy: { select: { id: true, email: true, fullName: true } },
          },
        },
      },
      orderBy: [{ createdAt: 'desc' }],
    });

    const mapped = users.map((u) => this.formatStaffRow(u));
    const filteredByInv = query.invitationState
      ? mapped.filter((m) => m.invitationStatus === query.invitationState!.toUpperCase())
      : mapped;

    const summary = {
      totalStaff: mapped.length,
      activeStaff: mapped.filter((m) => m.status === 'ACTIVE').length,
      pendingActivation: mapped.filter((m) => m.status === 'PENDING_ACTIVATION').length,
      suspendedStaff: mapped.filter((m) => m.status === 'SUSPENDED').length,
      disabledStaff: mapped.filter((m) => m.status === 'DISABLED').length,
      pendingInvitations: mapped.filter((m) => m.invitationStatus === 'PENDING').length,
      expiredInvitations: mapped.filter((m) => m.invitationStatus === 'EXPIRED').length,
    };

    return {
      items: filteredByInv.slice(skip, skip + take),
      total: filteredByInv.length,
      take,
      skip,
      summary,
    };
  }

  async findOne(id: string) {
    const user = await this.prisma.user.findUnique({
      where: { id },
      include: {
        role: { select: { id: true, name: true, description: true } },
        department: { select: { id: true, code: true, name: true } },
        lecturer: {
          include: {
            department: { select: { id: true, code: true, name: true } },
            courses: {
              select: { id: true, code: true, title: true, section: true },
              orderBy: { code: 'asc' },
            },
          },
        },
        staffInvitations: {
          orderBy: { createdAt: 'desc' },
          take: 10,
          include: {
            invitedBy: { select: { id: true, email: true, fullName: true } },
          },
        },
      },
    });
    if (!user || user.role.name === 'STUDENT') {
      throw new NotFoundException('Staff account not found');
    }
    const activity = await this.getActivity(id, 30);
    return {
      ...this.formatStaffRow(user),
      invitations: user.staffInvitations,
      activity,
    };
  }

  async getActivity(id: string, take = 50) {
    const user = await this.prisma.user.findUnique({
      where: { id },
      include: { lecturer: { select: { id: true } } },
    });
    if (!user) throw new NotFoundException('Staff account not found');

    const targetIds = [id, ...(user.lecturer ? [user.lecturer.id] : [])];
    return this.prisma.auditLog.findMany({
      where: {
        OR: [{ actorId: id }, { entityId: { in: targetIds } }],
      },
      include: { actor: { select: { id: true, email: true, fullName: true } } },
      orderBy: { createdAt: 'desc' },
      take: Math.min(take, 200),
    });
  }

  async create(actor: AuthUser, dto: CreateStaffDto, ipAddress?: string) {
    const roleName = dto.role.trim().toUpperCase();
    this.assertRoleAssignmentAllowed(actor, roleName);

    const role = await this.prisma.role.findUnique({ where: { name: roleName } });
    if (!role) throw new NotFoundException(`Role '${roleName}' not found`);

    const email = dto.email.trim().toLowerCase();
    const allowedDomains = this.config.get<string[]>('staff.emailDomains') ?? ['cug.edu.gh'];
    if (!allowedDomains.includes(email.split('@').at(-1) ?? '')) {
      throw new BadRequestException(`Staff invitations must use an approved institutional email domain (${allowedDomains.join(', ')}).`);
    }
    const staffNumber = dto.staffNumber.trim().toUpperCase();
    const fullName = dto.fullName.trim();

    const [existingEmail, existingStaffUser, existingLecturer] = await Promise.all([
      this.prisma.user.findUnique({ where: { email } }),
      this.prisma.user.findUnique({ where: { staffNumber } }),
      this.prisma.lecturer.findUnique({ where: { staffNumber } }),
    ]);

    if (existingEmail) {
      throw new ConflictException(`An account with email '${email}' already exists.`);
    }
    if (existingStaffUser || existingLecturer) {
      throw new ConflictException(`Staff ID '${staffNumber}' is already assigned.`);
    }

    const initialStatus: UserStatus =
      dto.status === 'SUSPENDED' || dto.status === 'DISABLED'
        ? dto.status
        : 'PENDING_ACTIVATION';

    const needsLecturerProfile =
      roleName === 'LECTURER' || (dto.courseIds && dto.courseIds.length > 0);
    const { firstName, lastName } = this.splitFullName(fullName);
    const defaultCampus = await this.prisma.campus.findFirst();

    const createdUser = await this.prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          email,
          fullName,
          staffNumber,
          title: dto.title?.trim() || null,
          departmentId: dto.departmentId ?? null,
          roleId: role.id,
          status: initialStatus,
          passwordHash: null,
        },
      });

      if (needsLecturerProfile) {
        const lecturer = await tx.lecturer.create({
          data: {
            userId: user.id,
            staffNumber,
            firstName,
            lastName,
            title: dto.title?.trim() || null,
            departmentId: dto.departmentId ?? null,
            campusId: defaultCampus?.id ?? null,
            status: initialStatus === 'SUSPENDED' ? 'SUSPENDED' : initialStatus === 'DISABLED' ? 'INACTIVE' : 'ACTIVE',
          },
        });
        if (dto.courseIds?.length) {
          await tx.course.updateMany({
            where: { id: { in: dto.courseIds } },
            data: { lecturerId: lecturer.id },
          });
        }
      }

      return user;
    });

    const invitationResult = await this.issueInvitationInternal(actor, createdUser.id, ipAddress);

    await this.audit.record({
      actorId: actor.id,
      action: 'staff.account_created',
      entityType: 'User',
      entityId: createdUser.id,
      ipAddress,
      metadata: {
        email,
        staffNumber,
        role: roleName,
        status: initialStatus,
        courseCount: dto.courseIds?.length ?? 0,
      },
    });

    const full = await this.findOne(createdUser.id);
    return {
      staff: full,
      invitation: invitationResult,
    };
  }

  async issueInvitation(actor: AuthUser, userId: string, ipAddress?: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { role: true },
    });
    if (!user || user.role.name === 'STUDENT') {
      throw new NotFoundException('Staff account not found');
    }
    if (user.status === 'DISABLED') {
      throw new BadRequestException(
        'Cannot invite a deactivated account. Reactivate the account first.',
      );
    }
    if (user.status === 'ACTIVE' && user.passwordHash) {
      throw new BadRequestException(
        'This staff account is already activated. Use Password Reset if the user needs new credentials.',
      );
    }
    return this.issueInvitationInternal(actor, userId, ipAddress, true);
  }

  private async issueInvitationInternal(
    actor: AuthUser,
    userId: string,
    ipAddress?: string,
    isRegeneration = false,
  ) {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      include: { role: true },
    });

    const ttlHours = await this.getInvitationExpiryHours();
    const expiresAt = new Date(Date.now() + ttlHours * 3600_000);
    const rawToken = randomToken(32);
    const tokenHash = sha256(rawToken);

    await this.prisma.staffInvitation.updateMany({
      where: { userId: user.id, acceptedAt: null, revokedAt: null },
      data: { revokedAt: new Date() },
    });

    const invitation = await this.prisma.staffInvitation.create({
      data: {
        userId: user.id,
        email: user.email,
        tokenHash,
        expiresAt,
        invitedById: actor.id,
        deliveryStatus: 'PENDING',
      },
    });

    const delivery = await this.mail.sendStaffInvitation({
      to: user.email,
      fullName: user.fullName ?? user.email,
      roleName: user.role.name,
      rawToken,
      expiresAt,
    });

    const deliveryStatus = delivery.delivered
      ? 'SENT'
      : delivery.driver === 'unconfigured'
        ? 'NOT_SENT_EMAIL_UNCONFIGURED'
        : 'FAILED';

    await this.prisma.staffInvitation.update({
      where: { id: invitation.id },
      data: {
        deliveryStatus,
        deliveryNote: delivery.reason ?? (delivery.delivered ? 'Delivered via SMTP' : null),
      },
    });

    await this.audit.record({
      actorId: actor.id,
      action: isRegeneration ? 'staff.invitation_regenerated' : 'staff.invitation_issued',
      entityType: 'StaffInvitation',
      entityId: invitation.id,
      ipAddress,
      metadata: {
        targetUserId: user.id,
        email: user.email,
        expiresAt: expiresAt.toISOString(),
        deliveryStatus,
      },
    });

    const activationUrl = this.mail.buildActivationUrl(rawToken);
    const isProduction = this.config.get<string>('env') === 'production';

    return {
      id: invitation.id,
      status: 'PENDING' as const,
      expiresAt,
      deliveryStatus,
      emailDelivered: delivery.delivered,
      emailConfigured: this.mail.getStatus().configured,
      deliveryMessage: delivery.delivered
        ? `Activation invitation sent to ${user.email}.`
        : delivery.reason ??
          'Email delivery is not configured. Share the one-time activation link through an approved institutional channel.',
      // Expose preview / manual share link only when email delivery isn't configured (and clearly flagged)
      activationLink: !delivery.delivered && (!isProduction || !this.mail.getStatus().configured)
        ? activationUrl
        : undefined,
      isDevPreview: !isProduction && !delivery.delivered,
    };
  }

  async update(actor: AuthUser, id: string, dto: UpdateStaffDto, ipAddress?: string) {
    const existing = await this.prisma.user.findUnique({
      where: { id },
      include: { role: true, lecturer: true },
    });
    if (!existing || existing.role.name === 'STUDENT') {
      throw new NotFoundException('Staff account not found');
    }

    // Protect existing admin accounts from modification by non-privileged staff
    if (ADMIN_ROLE_NAMES.has(existing.role.name)) {
      this.assertRoleAssignmentAllowed(actor, existing.role.name);
    }

    let nextRoleId = existing.roleId;
    let nextRoleName = existing.role.name;
    if (dto.role && dto.role.trim().toUpperCase() !== existing.role.name) {
      nextRoleName = dto.role.trim().toUpperCase();
      this.assertRoleAssignmentAllowed(actor, nextRoleName);
      const role = await this.prisma.role.findUnique({ where: { name: nextRoleName } });
      if (!role) throw new NotFoundException(`Role '${nextRoleName}' not found`);
      nextRoleId = role.id;
    }

    const nextStaffNumber = dto.staffNumber?.trim().toUpperCase() ?? existing.staffNumber;
    if (nextStaffNumber && nextStaffNumber !== existing.staffNumber) {
      const clash = await this.prisma.user.findFirst({
        where: { staffNumber: nextStaffNumber, id: { not: id } },
      });
      if (clash) {
        throw new ConflictException(`Staff ID '${nextStaffNumber}' is already assigned.`);
      }
    }

    let nextStatus = existing.status;
    let revokeSessions = false;
    if (dto.status && dto.status !== existing.status) {
      if (dto.status === 'ACTIVE' && !existing.passwordHash) {
        throw new BadRequestException(
          'Cannot mark account ACTIVE before the staff member sets their password via activation.',
        );
      }
      if (id === actor.id && (dto.status === 'SUSPENDED' || dto.status === 'DISABLED')) {
        throw new BadRequestException('You cannot suspend or deactivate your own account.');
      }
      nextStatus = dto.status;
      if (dto.status === 'SUSPENDED' || dto.status === 'DISABLED') {
        revokeSessions = true;
      }
    }

    const nextFullName = dto.fullName?.trim() ?? existing.fullName ?? '';
    const { firstName, lastName } = this.splitFullName(nextFullName || existing.email);
    const defaultCampus = await this.prisma.campus.findFirst();

    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id },
        data: {
          fullName: dto.fullName ? nextFullName : undefined,
          staffNumber: nextStaffNumber,
          title: dto.title !== undefined ? dto.title?.trim() || null : undefined,
          departmentId: dto.departmentId !== undefined ? dto.departmentId : undefined,
          roleId: nextRoleId,
          status: nextStatus,
          ...(revokeSessions ? { tokenVersion: { increment: 1 } } : {}),
        },
      });

      const needsLecturer =
        nextRoleName === 'LECTURER' ||
        Boolean(existing.lecturer) ||
        (dto.courseIds && dto.courseIds.length > 0);

      let lecturerId = existing.lecturer?.id;
      if (needsLecturer) {
        if (existing.lecturer) {
          await tx.lecturer.update({
            where: { id: existing.lecturer.id },
            data: {
              staffNumber: nextStaffNumber ?? existing.lecturer.staffNumber,
              ...(dto.fullName ? { firstName, lastName } : {}),
              title: dto.title !== undefined ? dto.title?.trim() || null : undefined,
              departmentId: dto.departmentId !== undefined ? dto.departmentId : undefined,
              status:
                nextStatus === 'SUSPENDED'
                  ? 'SUSPENDED'
                  : nextStatus === 'DISABLED'
                    ? 'INACTIVE'
                    : 'ACTIVE',
            },
          });
        } else {
          const lec = await tx.lecturer.create({
            data: {
              userId: id,
              staffNumber: nextStaffNumber ?? `S-${id.slice(0, 6).toUpperCase()}`,
              firstName,
              lastName,
              title: dto.title?.trim() || null,
              departmentId: dto.departmentId ?? existing.departmentId,
              campusId: defaultCampus?.id ?? null,
              status:
                nextStatus === 'SUSPENDED'
                  ? 'SUSPENDED'
                  : nextStatus === 'DISABLED'
                    ? 'INACTIVE'
                    : 'ACTIVE',
            },
          });
          lecturerId = lec.id;
        }
      }

      if (dto.courseIds !== undefined && lecturerId) {
        await tx.course.updateMany({
          where: { lecturerId, id: { notIn: dto.courseIds } },
          data: { lecturerId: null },
        });
        if (dto.courseIds.length > 0) {
          await tx.course.updateMany({
            where: { id: { in: dto.courseIds } },
            data: { lecturerId },
          });
        }
      }
    });

    await this.audit.record({
      actorId: actor.id,
      action: 'staff.account_updated',
      entityType: 'User',
      entityId: id,
      ipAddress,
      metadata: {
        role: nextRoleName,
        status: nextStatus,
        coursesUpdated: dto.courseIds !== undefined,
      },
    });

    return this.findOne(id);
  }

  async suspend(actor: AuthUser, id: string, reason?: string, ipAddress?: string) {
    if (id === actor.id) {
      throw new BadRequestException('You cannot suspend your own account.');
    }
    const existing = await this.prisma.user.findUnique({
      where: { id },
      include: { role: true, lecturer: true },
    });
    if (!existing || existing.role.name === 'STUDENT') {
      throw new NotFoundException('Staff account not found');
    }
    if (ADMIN_ROLE_NAMES.has(existing.role.name)) {
      this.assertRoleAssignmentAllowed(actor, existing.role.name);
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id },
        data: { status: 'SUSPENDED', tokenVersion: { increment: 1 } },
      });
      if (existing.lecturer) {
        await tx.lecturer.update({
          where: { id: existing.lecturer.id },
          data: { status: 'SUSPENDED' },
        });
      }
    });

    await this.audit.record({
      actorId: actor.id,
      action: 'staff.account_suspended',
      entityType: 'User',
      entityId: id,
      ipAddress,
      metadata: { email: existing.email, reason: reason?.trim() || 'Suspended by ICT Directorate' },
    });

    return this.findOne(id);
  }

  async reactivate(actor: AuthUser, id: string, reason?: string, ipAddress?: string) {
    const existing = await this.prisma.user.findUnique({
      where: { id },
      include: { role: true, lecturer: true },
    });
    if (!existing || existing.role.name === 'STUDENT') {
      throw new NotFoundException('Staff account not found');
    }
    if (ADMIN_ROLE_NAMES.has(existing.role.name)) {
      this.assertRoleAssignmentAllowed(actor, existing.role.name);
    }

    const targetStatus: UserStatus = existing.passwordHash ? 'ACTIVE' : 'PENDING_ACTIVATION';

    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id },
        data: { status: targetStatus },
      });
      if (existing.lecturer) {
        await tx.lecturer.update({
          where: { id: existing.lecturer.id },
          data: { status: 'ACTIVE' },
        });
      }
    });

    await this.audit.record({
      actorId: actor.id,
      action: 'staff.account_reactivated',
      entityType: 'User',
      entityId: id,
      ipAddress,
      metadata: {
        email: existing.email,
        restoredStatus: targetStatus,
        reason: reason?.trim() || 'Reactivated by ICT Directorate',
      },
    });

    return this.findOne(id);
  }

  async deactivate(actor: AuthUser, id: string, reason?: string, ipAddress?: string) {
    if (id === actor.id) {
      throw new BadRequestException('You cannot deactivate your own account.');
    }
    const existing = await this.prisma.user.findUnique({
      where: { id },
      include: { role: true, lecturer: true },
    });
    if (!existing || existing.role.name === 'STUDENT') {
      throw new NotFoundException('Staff account not found');
    }
    if (ADMIN_ROLE_NAMES.has(existing.role.name)) {
      this.assertRoleAssignmentAllowed(actor, existing.role.name);
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id },
        data: { status: 'DISABLED', tokenVersion: { increment: 1 } },
      });
      if (existing.lecturer) {
        await tx.lecturer.update({
          where: { id: existing.lecturer.id },
          data: { status: 'INACTIVE' },
        });
      }
      await tx.staffInvitation.updateMany({
        where: { userId: id, acceptedAt: null, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await tx.passwordResetToken.updateMany({
        where: { userId: id, usedAt: null, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    });

    await this.audit.record({
      actorId: actor.id,
      action: 'staff.account_deactivated',
      entityType: 'User',
      entityId: id,
      ipAddress,
      metadata: { email: existing.email, reason: reason?.trim() || 'Deactivated by ICT Directorate' },
    });

    return this.findOne(id);
  }

  async initiatePasswordReset(actor: AuthUser, id: string, ipAddress?: string) {
    const existing = await this.prisma.user.findUnique({
      where: { id },
      include: { role: true },
    });
    if (!existing || existing.role.name === 'STUDENT') {
      throw new NotFoundException('Staff account not found');
    }
    if (existing.status === 'DISABLED') {
      throw new BadRequestException('Cannot reset password for a deactivated account.');
    }
    if (!existing.passwordHash) {
      throw new BadRequestException(
        'Staff member has not activated their account yet. Regenerate their activation invitation instead.',
      );
    }

    const setting = await this.prisma.systemSetting.findUnique({ where: { id: 'default' } });
    const ttlMinutes =
      setting?.passwordResetExpiryMinutes ??
      this.config.get<number>('staff.passwordResetExpiryMinutes') ??
      30;
    const expiresAt = new Date(Date.now() + ttlMinutes * 60_000);
    const rawToken = randomToken(32);
    const tokenHash = sha256(rawToken);

    await this.prisma.$transaction(async (tx) => {
      await tx.passwordResetToken.updateMany({
        where: { userId: id, usedAt: null, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await tx.passwordResetToken.create({
        data: {
          userId: id,
          tokenHash,
          expiresAt,
          initiatedById: actor.id,
          requestedByIp: ipAddress,
        },
      });
      await tx.user.update({
        where: { id },
        data: { tokenVersion: { increment: 1 } },
      });
    });

    const delivery = await this.mail.sendPasswordReset({
      to: existing.email,
      fullName: existing.fullName ?? existing.email,
      rawToken,
      expiresAt,
    });

    await this.audit.record({
      actorId: actor.id,
      action: 'staff.password_reset_initiated',
      entityType: 'User',
      entityId: id,
      ipAddress,
      metadata: { email: existing.email, expiresAt: expiresAt.toISOString(), delivered: delivery.delivered },
    });

    const resetUrl = this.mail.buildPasswordResetUrl(rawToken);
    const isProduction = this.config.get<string>('env') === 'production';

    return {
      expiresAt,
      emailDelivered: delivery.delivered,
      emailConfigured: this.mail.getStatus().configured,
      deliveryMessage: delivery.delivered
        ? `Password reset link sent to ${existing.email}. Existing sessions have been revoked.`
        : delivery.reason ??
          'Email delivery is not configured. Share this single-use reset link through an approved institutional channel.',
      resetLink: !delivery.delivered && (!isProduction || !this.mail.getStatus().configured)
        ? resetUrl
        : undefined,
    };
  }
}
