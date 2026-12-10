import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomToken, sha256 } from '../common/utils/crypto';
import { AuthUser } from '../common/decorators/current-user.decorator';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeService } from '../realtime/realtime.service';
import { AuditService } from '../audit/audit.service';
import { CreateSessionDto, UpdateSessionDto } from './dto/attendance.dto';

@Injectable()
export class SessionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly realtime: RealtimeService,
    private readonly audit: AuditService,
  ) {}

  async create(user: AuthUser, dto: CreateSessionDto) {
    const start = new Date(dto.scheduledStart);
    const end = new Date(dto.scheduledEnd);
    if (end <= start) throw new BadRequestException('scheduledEnd must be after scheduledStart');

    const lecturerId =
      user.roleName === 'LECTURER' ? user.id : (dto.lecturerId ?? user.id);
    if (user.roleName === 'LECTURER' && dto.lecturerId && dto.lecturerId !== user.id) {
      throw new ForbiddenException('Lecturers can only create their own sessions');
    }

    const settings = await this.prisma.systemSetting.findUnique({ where: { id: 'default' } });

    const session = await this.prisma.attendanceSession.create({
      data: {
        courseId: dto.courseId,
        semester: dto.semester ?? settings?.activeSemester,
        lecturerId,
        venueId: dto.venueId,
        title: dto.title,
        scheduledStart: start,
        scheduledEnd: end,
        status: dto.openImmediately ? 'OPEN' : 'SCHEDULED',
        openedAt: dto.openImmediately ? new Date() : null,
        qrRefreshSeconds: dto.qrRefreshSeconds ?? settings?.defaultQrRefreshSeconds ?? 30,
        lateAfterMinutes:
          dto.lateAfterMinutes ??
          settings?.defaultLateAfterMinutes ??
          this.config.get<number>('attendance.lateAfterMinutes') ??
          15,
        requirePasskey: dto.requirePasskey ?? settings?.enforceWebAuthnPasskey ?? true,
        requireLocation: dto.requireLocation ?? true,
        requireSelfie: dto.requireSelfie ?? false,
        allowManualVerification: dto.allowManualVerification ?? true,
      },
      include: { course: true, venue: true },
    });

    await this.audit.record({
      actorId: user.id,
      action: 'session.created',
      entityType: 'AttendanceSession',
      entityId: session.id,
      metadata: { courseId: dto.courseId, lecturerId, openImmediately: !!dto.openImmediately },
    });

    if (dto.openImmediately) {
      this.realtime.emitSessionStatus(session.id, 'OPEN');
    }

    return session;
  }

  async list(query: {
    courseId?: string;
    lecturerId?: string;
    status?: string;
    from?: string;
    to?: string;
    take?: number;
  }) {
    return this.prisma.attendanceSession.findMany({
      where: {
        ...(query.courseId ? { courseId: query.courseId } : {}),
        ...(query.lecturerId ? { lecturerId: query.lecturerId } : {}),
        ...(query.status ? { status: query.status as never } : {}),
        ...(query.from || query.to
          ? {
              scheduledStart: {
                ...(query.from ? { gte: new Date(query.from) } : {}),
                ...(query.to ? { lte: new Date(query.to) } : {}),
              },
            }
          : {}),
      },
      include: {
        course: { select: { id: true, code: true, title: true, section: true } },
        venue: { select: { id: true, name: true, geoRadiusMeters: true, calibrationStatus: true } },
        lecturer: {
          select: {
            id: true,
            email: true,
            lecturer: { select: { firstName: true, lastName: true, title: true } },
          },
        },
        _count: { select: { attendanceRecords: true, checkInAttempts: true } },
      },
      orderBy: { scheduledStart: 'desc' },
      take: Math.min(query.take ?? 100, 500),
    });
  }

  async findOne(id: string) {
    const session = await this.prisma.attendanceSession.findUnique({
      where: { id },
      include: {
        course: { include: { department: true } },
        venue: { include: { campus: true } },
        lecturer: {
          select: {
            id: true,
            email: true,
            lecturer: { select: { id: true, staffNumber: true, firstName: true, lastName: true, title: true } },
          },
        },
        _count: { select: { attendanceRecords: true, checkInAttempts: true, qrTokens: true } },
      },
    });
    if (!session) throw new NotFoundException('Session not found');
    return session;
  }

  private async assertCanManage(user: AuthUser, session: { lecturerId: string }) {
    const privileged = ['ADMIN', 'ICT_ADMIN', 'SUPER_ADMIN'].includes(user.roleName);
    const isOwner = session.lecturerId === user.id;
    if (!privileged && !isOwner) {
      throw new ForbiddenException('Only the session lecturer or an admin can manage this session');
    }
  }

  async update(user: AuthUser, id: string, dto: UpdateSessionDto) {
    const session = await this.findOne(id);
    await this.assertCanManage(user, session);
    if (session.status !== 'SCHEDULED') {
      throw new BadRequestException('Only SCHEDULED sessions can be edited');
    }
    return this.prisma.attendanceSession.update({ where: { id }, data: dto });
  }

  async open(user: AuthUser, id: string) {
    const session = await this.findOne(id);
    await this.assertCanManage(user, session);
    if (session.status !== 'SCHEDULED') {
      throw new BadRequestException(`Cannot open a session in status ${session.status}`);
    }
    const updated = await this.prisma.attendanceSession.update({
      where: { id },
      data: { status: 'OPEN', openedAt: new Date() },
    });
    this.realtime.emitSessionStatus(id, 'OPEN');
    await this.audit.record({
      actorId: user.id,
      action: 'session.opened',
      entityType: 'AttendanceSession',
      entityId: id,
    });
    return updated;
  }

  async close(user: AuthUser, id: string) {
    const session = await this.findOne(id);
    await this.assertCanManage(user, session);
    if (session.status === 'CLOSED' || session.status === 'CANCELLED') {
      throw new BadRequestException(`Session already ${session.status}`);
    }

    const closed = await this.prisma.$transaction(async (tx) => {
      await tx.qrToken.updateMany({
        where: { sessionId: id, revokedAt: null },
        data: { revokedAt: new Date(), revokedById: user.id },
      });
      const updated = await tx.attendanceSession.update({
        where: { id },
        data: { status: 'CLOSED', closedAt: new Date() },
      });

      const registrations = await tx.courseRegistration.findMany({
        where: {
          courseId: session.courseId,
          status: 'ENROLLED',
          ...(session.semester ? { semester: session.semester } : {}),
        },
        select: { studentId: true },
      });
      const existing = await tx.attendanceRecord.findMany({
        where: { sessionId: id },
        select: { studentId: true },
      });
      const have = new Set(existing.map((r) => r.studentId));
      const absent = registrations
        .map((r) => r.studentId)
        .filter((sid) => !have.has(sid));
      if (absent.length) {
        await tx.attendanceRecord.createMany({
          data: absent.map((studentId) => ({
            sessionId: id,
            studentId,
            status: 'ABSENT' as const,
            source: 'MANUAL' as const,
            correctionReason: 'auto_absent_on_close',
          })),
        });
      }
      return { session: updated, absentCount: absent.length };
    });

    this.realtime.emitSessionStatus(id, 'CLOSED', { absentCount: closed.absentCount });
    await this.audit.record({
      actorId: user.id,
      action: 'session.closed',
      entityType: 'AttendanceSession',
      entityId: id,
      metadata: { absentCount: closed.absentCount },
    });
    return closed.session;
  }

  async cancel(user: AuthUser, id: string) {
    const session = await this.findOne(id);
    await this.assertCanManage(user, session);
    const updated = await this.prisma.attendanceSession.update({
      where: { id },
      data: { status: 'CANCELLED', closedAt: new Date() },
    });
    await this.audit.record({
      actorId: user.id,
      action: 'session.cancelled',
      entityType: 'AttendanceSession',
      entityId: id,
    });
    return updated;
  }

  async issueQrToken(user: AuthUser, sessionId: string, ttlSeconds?: number) {
    const session = await this.findOne(sessionId);
    await this.assertCanManage(user, session);
    if (session.status !== 'OPEN' && session.status !== 'SCHEDULED') {
      throw new BadRequestException('QR tokens can only be issued for OPEN or SCHEDULED sessions');
    }

    const defaultTtlMs = (this.config.get<number>('attendance.qrTokenTtlMinutes') ?? 120) * 60_000;
    const requestedMs = ttlSeconds ? ttlSeconds * 1000 : defaultTtlMs;
    const raw = randomToken(24);
    const expiresAt = new Date(Date.now() + requestedMs);
    const effectiveExpiry =
      session.scheduledEnd.getTime() + 15 * 60_000 < expiresAt.getTime()
        ? new Date(session.scheduledEnd.getTime() + 15 * 60_000)
        : expiresAt;

    const token = await this.prisma.qrToken.create({
      data: {
        sessionId,
        tokenHash: sha256(raw),
        expiresAt: effectiveExpiry,
        createdById: user.id,
      },
    });
    await this.audit.record({
      actorId: user.id,
      action: 'qr.issued',
      entityType: 'QrToken',
      entityId: token.id,
      metadata: { sessionId },
    });
    return {
      id: token.id,
      token: raw,
      checkInUrl: `/check-in/${raw}`,
      expiresAt: token.expiresAt,
      qrRefreshSeconds: session.qrRefreshSeconds,
    };
  }

  async revokeQrToken(user: AuthUser, tokenId: string) {
    const token = await this.prisma.qrToken.findUnique({ where: { id: tokenId } });
    if (!token) throw new NotFoundException('QR token not found');
    const session = await this.findOne(token.sessionId);
    await this.assertCanManage(user, session);
    if (token.revokedAt) throw new BadRequestException('Token already revoked');
    const updated = await this.prisma.qrToken.update({
      where: { id: tokenId },
      data: { revokedAt: new Date(), revokedById: user.id },
    });
    await this.audit.record({
      actorId: user.id,
      action: 'qr.revoked',
      entityType: 'QrToken',
      entityId: tokenId,
    });
    return updated;
  }

  async listQrTokens(sessionId: string) {
    return this.prisma.qrToken.findMany({
      where: { sessionId },
      select: {
        id: true,
        expiresAt: true,
        revokedAt: true,
        createdAt: true,
        createdBy: { select: { email: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async resolveToken(rawToken: string) {
    const hash = sha256(rawToken);
    return this.prisma.qrToken.findUnique({
      where: { tokenHash: hash },
      include: {
        session: {
          include: {
            course: { select: { id: true, code: true, title: true, section: true } },
            venue: {
              select: {
                id: true,
                name: true,
                roomNumber: true,
                latitude: true,
                longitude: true,
                geoRadiusMeters: true,
                maxAccuracyMeters: true,
                calibrationStatus: true,
                campus: { select: { name: true, code: true } },
              },
            },
            lecturer: {
              select: {
                id: true,
                email: true,
                lecturer: { select: { firstName: true, lastName: true, title: true } },
              },
            },
          },
        },
      },
    });
  }
}
