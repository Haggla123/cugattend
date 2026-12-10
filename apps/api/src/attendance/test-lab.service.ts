import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AuthUser } from '../common/decorators/current-user.decorator';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { SessionsService } from './sessions.service';

const COURSE_CODE = 'CUG-DEMO-QR';
const STUDENT_NUMBER = 'CUG-TEST-001';
const TITLES = {
  FIRST_TIME: 'TEST ONLY — First Time Binding',
  RETURNING: 'TEST ONLY — Returning Student',
} as const;

@Injectable()
export class TestLabService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly audit: AuditService,
    private readonly sessions: SessionsService,
  ) {}

  private assertEnabled() {
    const environment = this.config.get<string>('env') ?? process.env.NODE_ENV;
    if (environment !== 'development' && environment !== 'test') {
      throw new ForbiddenException('The test lab is disabled outside development and test environments.');
    }
  }

  async state() {
    this.assertEnabled();
    const student = await this.prisma.student.findUnique({
      where: { studentNumber: STUDENT_NUMBER },
      include: {
        devices: { select: { id: true, status: true, deviceLabel: true, boundAt: true } },
        attendanceRecords: {
          where: { session: { course: { code: COURSE_CODE } } },
          include: { session: { select: { id: true, title: true, status: true } } },
          orderBy: { createdAt: 'desc' },
          take: 10,
        },
        registrations: {
          where: { course: { code: COURSE_CODE } },
          include: { course: { select: { code: true, title: true } } },
        },
      },
    });
    if (!student) throw new NotFoundException('Test student is not seeded. Run npm run db:seed.');

    const sessions = await this.prisma.attendanceSession.findMany({
      where: { course: { code: COURSE_CODE }, title: { startsWith: 'TEST ONLY' } },
      include: {
        course: { select: { code: true, title: true } },
        venue: { select: { name: true } },
        _count: { select: { attendanceRecords: true, checkInAttempts: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 10,
    });
    return {
      student: {
        id: student.id,
        studentNumber: student.studentNumber,
        fullName: `${student.firstName} ${student.lastName}`,
        status: student.status,
        devices: student.devices,
        registrations: student.registrations,
        attendance: student.attendanceRecords,
      },
      sessions,
    };
  }

  async createSession(user: AuthUser, stage: keyof typeof TITLES) {
    this.assertEnabled();
    const title = TITLES[stage];
    if (!title) throw new NotFoundException('Unknown test stage.');
    const [course, student, venue, lecturer] = await Promise.all([
      this.prisma.course.findUnique({ where: { code: COURSE_CODE } }),
      this.prisma.student.findUnique({ where: { studentNumber: STUDENT_NUMBER } }),
      this.prisma.venue.findFirst({ where: { roomNumber: 'DEMO-TEST' } }),
      this.prisma.lecturer.findUnique({ where: { staffNumber: 'L-0001' }, include: { user: true } }),
    ]);
    if (!course || !student || !venue || !lecturer) {
      throw new NotFoundException('Test fixtures are missing. Run npm run db:seed.');
    }
    const registration = await this.prisma.courseRegistration.findFirst({
      where: { studentId: student.id, courseId: course.id, status: 'ENROLLED', semester: course.semester ?? undefined },
    });
    if (!registration) throw new NotFoundException('Test student course registration is missing.');

    const now = new Date();
    const session = await this.prisma.$transaction(async (tx) => {
      const previous = await tx.attendanceSession.findMany({
        where: { courseId: course.id, title, status: 'OPEN' },
        select: { id: true },
      });
      for (const old of previous) {
        await tx.qrToken.updateMany({ where: { sessionId: old.id, revokedAt: null }, data: { revokedAt: now, revokedById: user.id } });
      }
      await tx.attendanceSession.updateMany({
        where: { courseId: course.id, title, status: 'OPEN' },
        data: { status: 'CLOSED', closedAt: now },
      });
      return tx.attendanceSession.create({
        data: {
          courseId: course.id,
          semester: course.semester ?? '2026/2027-SEM1',
          lecturerId: lecturer.userId,
          venueId: venue.id,
          title,
          scheduledStart: new Date(now.getTime() - 5 * 60_000),
          scheduledEnd: new Date(now.getTime() + 2 * 60 * 60_000),
          openedAt: now,
          status: 'OPEN',
          qrRefreshSeconds: 30,
          lateAfterMinutes: 15,
          requirePasskey: true,
          requireLocation: true,
          requireSelfie: true,
          allowManualVerification: true,
        },
      });
    });
    const qr = await this.sessions.issueQrToken(user, session.id, 600);
    await this.audit.record({
      actorId: user.id,
      action: 'test_lab.session_created',
      entityType: 'AttendanceSession',
      entityId: session.id,
      metadata: { stage, studentNumber: STUDENT_NUMBER, expiresAt: qr.expiresAt.toISOString() },
    });
    return { session, qr };
  }

  async reset(user: AuthUser, part: 'device' | 'attendance' | 'all') {
    this.assertEnabled();
    const student = await this.prisma.student.findUnique({ where: { studentNumber: STUDENT_NUMBER } });
    const course = await this.prisma.course.findUnique({ where: { code: COURSE_CODE } });
    if (!student || !course) throw new NotFoundException('Test fixtures are missing. Run npm run db:seed.');
    const sessionFilter = { session: { courseId: course.id, title: { startsWith: 'TEST ONLY' } } };
    await this.prisma.$transaction(async (tx) => {
      if (part === 'attendance' || part === 'all') {
        await tx.attendanceRecord.deleteMany({ where: { studentId: student.id, ...sessionFilter } });
        await tx.checkInAttempt.deleteMany({ where: { studentId: student.id, ...sessionFilter } });
      }
      if (part === 'device' || part === 'all') {
        const credentialEvidence = await tx.checkInAttempt.count({
          where: { studentId: student.id, ...sessionFilter, credentialId: { not: null } },
        });
        if (credentialEvidence > 0 && part === 'device') {
          throw new BadRequestException('Test attendance attempts reference this device. Use “Reset both” to clear only the dedicated test student’s attendance evidence and device binding together.');
        }
        await tx.deviceReplacementRequest.deleteMany({ where: { studentId: student.id } });
        await tx.deviceAuthorization.deleteMany({ where: { studentId: student.id } });
        const devices = await tx.studentDevice.findMany({ where: { studentId: student.id }, select: { credentialId: true } });
        await tx.studentDevice.deleteMany({ where: { studentId: student.id } });
        const credentialIds = devices.map((d) => d.credentialId);
        if (credentialIds.length) {
          await tx.webAuthnCredential.deleteMany({ where: { id: { in: credentialIds } } });
        }
      }
    });
    await this.audit.record({
      actorId: user.id,
      action: 'test_lab.reset',
      entityType: 'Student',
      entityId: student.id,
      metadata: { part, studentNumber: STUDENT_NUMBER },
    });
    return this.state();
  }
}
