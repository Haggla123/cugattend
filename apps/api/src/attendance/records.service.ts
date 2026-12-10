import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AuthUser } from '../common/decorators/current-user.decorator';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeService } from '../realtime/realtime.service';
import { StorageService } from '../storage/storage.service';

@Injectable()
export class RecordsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly realtime: RealtimeService,
    private readonly storage: StorageService,
  ) {}

  async list(query: {
    sessionId?: string;
    studentId?: string;
    status?: string;
    courseId?: string;
    semester?: string;
    take?: number;
    skip?: number;
  }) {
    const take = Math.min(query.take ?? 200, 1000);
    const skip = query.skip ?? 0;
    const where = {
      ...(query.sessionId ? { sessionId: query.sessionId } : {}),
      ...(query.studentId ? { studentId: query.studentId } : {}),
      ...(query.status ? { status: query.status as never } : {}),
      ...(query.courseId || query.semester
        ? {
            session: {
              ...(query.courseId ? { courseId: query.courseId } : {}),
              ...(query.semester ? { semester: query.semester } : {}),
            },
          }
        : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.attendanceRecord.findMany({
        where,
        include: {
          student: { select: { id: true, studentNumber: true, firstName: true, lastName: true } },
          session: {
            select: {
              id: true,
              title: true,
              scheduledStart: true,
              courseId: true,
              course: { select: { code: true, title: true } },
              venue: { select: { name: true } },
            },
          },
          checkInAttempt: {
            select: {
              id: true,
              result: true,
              verificationState: true,
              createdAt: true,
              locationVerified: true,
              locationDistanceMeters: true,
              selfieObjectKey: true,
            },
          },
        },
        orderBy: { createdAt: 'desc' },
        take,
        skip,
      }),
      this.prisma.attendanceRecord.count({ where }),
    ]);
    return { items, total, take, skip };
  }

  async mine(user: AuthUser) {
    const student = await this.prisma.student.findUnique({ where: { userId: user.id } });
    if (!student) return { records: [], pendingAttempts: [], summary: { attended: 0, total: 0, percentage: 100 } };

    const [records, pendingAttempts, registrations] = await Promise.all([
      this.prisma.attendanceRecord.findMany({
        where: { studentId: student.id },
        include: {
          session: {
            include: {
              course: { select: { id: true, code: true, title: true, section: true } },
              venue: { select: { name: true } },
            },
          },
          checkInAttempt: {
            select: {
              id: true,
              locationVerified: true,
              locationDistanceMeters: true,
              selfieObjectKey: true,
              verificationState: true,
            },
          },
        },
        orderBy: { createdAt: 'desc' },
        take: 500,
      }),
      this.prisma.checkInAttempt.findMany({
        where: { studentId: student.id, verificationState: 'PENDING_REVIEW' },
        include: {
          session: {
            include: {
              course: { select: { id: true, code: true, title: true } },
              venue: { select: { name: true } },
            },
          },
        },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.courseRegistration.findMany({
        where: { studentId: student.id, status: 'ENROLLED' },
        include: { course: { select: { id: true, code: true, title: true } } },
      }),
    ]);

    const attended = records.filter((r) => r.status === 'PRESENT' || r.status === 'LATE' || r.status === 'EXCUSED').length;
    const total = records.length;
    const percentage = total > 0 ? Math.round((attended / total) * 100) : 100;

    return {
      student: {
        id: student.id,
        studentNumber: student.studentNumber,
        fullName: `${student.firstName} ${student.lastName}`,
      },
      records,
      pendingAttempts,
      enrolledCourses: registrations.map((r) => r.course),
      summary: { attended, total, percentage },
    };
  }

  async sessionSummary(sessionId: string) {
    const grouped = await this.prisma.attendanceRecord.groupBy({
      by: ['status'],
      where: { sessionId },
      _count: { _all: true },
    });
    const counts = { PRESENT: 0, LATE: 0, ABSENT: 0, EXCUSED: 0 };
    for (const g of grouped) counts[g.status] = g._count._all;
    const pendingReview = await this.prisma.checkInAttempt.count({
      where: { sessionId, verificationState: 'PENDING_REVIEW' },
    });
    const total = counts.PRESENT + counts.LATE + counts.ABSENT + counts.EXCUSED;
    const attempts = await this.prisma.checkInAttempt.count({ where: { sessionId } });
    return {
      sessionId,
      counts,
      pendingReview,
      total,
      attendanceRate: total ? Math.round(((counts.PRESENT + counts.LATE) / total) * 1000) / 10 : 0,
      totalAttempts: attempts,
    };
  }

  /**
   * Live attendance monitoring roster.
   * Rule: While session is OPEN, students without a record are "NOT_CHECKED_IN" (never ABSENT).
   */
  async getSessionMonitoring(sessionId: string) {
    const session = await this.prisma.attendanceSession.findUnique({
      where: { id: sessionId },
      include: {
        course: true,
        venue: true,
        lecturer: {
          select: { id: true, email: true, lecturer: { select: { firstName: true, lastName: true, title: true } } },
        },
      },
    });
    if (!session) throw new NotFoundException('Session not found');

    const [registrations, records, attempts] = await Promise.all([
      this.prisma.courseRegistration.findMany({
        where: {
          courseId: session.courseId,
          status: 'ENROLLED',
          ...(session.semester ? { semester: session.semester } : {}),
        },
        include: {
          student: { select: { id: true, studentNumber: true, firstName: true, lastName: true } },
        },
        orderBy: { student: { studentNumber: 'asc' } },
      }),
      this.prisma.attendanceRecord.findMany({
        where: { sessionId },
        include: {
          checkInAttempt: {
            select: {
              id: true,
              locationVerified: true,
              locationDistanceMeters: true,
              accuracyMeters: true,
              selfieObjectKey: true,
              createdAt: true,
            },
          },
        },
      }),
      this.prisma.checkInAttempt.findMany({
        where: { sessionId, verificationState: 'PENDING_REVIEW' },
        orderBy: { createdAt: 'desc' },
      }),
    ]);

    const recordByStudent = new Map(records.map((r) => [r.studentId, r]));
    const pendingByStudent = new Map(attempts.map((a) => [a.studentId ?? '', a]));

    const roster = registrations.map((reg) => {
      const rec = recordByStudent.get(reg.studentId);
      const pending = pendingByStudent.get(reg.studentId);
      if (rec) {
        return {
          studentId: reg.student.id,
          studentNumber: reg.student.studentNumber,
          studentName: `${reg.student.firstName} ${reg.student.lastName}`,
          displayStatus: rec.status as 'PRESENT' | 'LATE' | 'ABSENT' | 'EXCUSED',
          recordId: rec.id,
          attemptId: rec.checkInAttemptId,
          checkedInAt: rec.checkInAttempt?.createdAt ?? rec.createdAt,
          distanceMeters: rec.checkInAttempt?.locationDistanceMeters ?? null,
          locationVerified: rec.checkInAttempt?.locationVerified ?? null,
          hasSelfie: !!rec.checkInAttempt?.selfieObjectKey,
          source: rec.source,
        };
      }
      if (pending) {
        return {
          studentId: reg.student.id,
          studentNumber: reg.student.studentNumber,
          studentName: `${reg.student.firstName} ${reg.student.lastName}`,
          displayStatus: 'PENDING_REVIEW' as const,
          recordId: null,
          attemptId: pending.id,
          checkedInAt: pending.createdAt,
          distanceMeters: pending.locationDistanceMeters,
          locationVerified: pending.locationVerified,
          hasSelfie: !!pending.selfieObjectKey,
          reviewNote: pending.reviewNote,
          source: 'CHECK_IN' as const,
        };
      }
      return {
        studentId: reg.student.id,
        studentNumber: reg.student.studentNumber,
        studentName: `${reg.student.firstName} ${reg.student.lastName}`,
        displayStatus: session.status === 'CLOSED' ? ('ABSENT' as const) : ('NOT_CHECKED_IN' as const),
        recordId: null,
        attemptId: null,
        checkedInAt: null,
        distanceMeters: null,
        locationVerified: null,
        hasSelfie: false,
        source: null,
      };
    });

    const counts = {
      totalEnrolled: roster.length,
      present: roster.filter((r) => r.displayStatus === 'PRESENT').length,
      late: roster.filter((r) => r.displayStatus === 'LATE').length,
      pendingReview: roster.filter((r) => r.displayStatus === 'PENDING_REVIEW').length,
      notCheckedIn: roster.filter((r) => r.displayStatus === 'NOT_CHECKED_IN').length,
      absent: roster.filter((r) => r.displayStatus === 'ABSENT').length,
      excused: roster.filter((r) => r.displayStatus === 'EXCUSED').length,
    };

    return { session, counts, roster };
  }

  async listPendingCases(user: AuthUser, sessionId?: string) {
    const privileged = ['ADMIN', 'ICT_ADMIN'].includes(user.roleName);
    const attempts = await this.prisma.checkInAttempt.findMany({
      where: {
        verificationState: 'PENDING_REVIEW',
        ...(sessionId ? { sessionId } : {}),
        ...(!privileged ? { session: { lecturerId: user.id } } : {}),
      },
      include: {
        student: { select: { id: true, studentNumber: true, firstName: true, lastName: true } },
        session: {
          include: {
            course: { select: { id: true, code: true, title: true } },
            venue: { select: { id: true, name: true, geoRadiusMeters: true } },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    return attempts.map((a) => ({
      id: a.id,
      sessionId: a.sessionId,
      student: a.student,
      course: a.session.course,
      venue: a.session.venue,
      createdAt: a.createdAt,
      locationDistanceMeters: a.locationDistanceMeters,
      accuracyMeters: a.accuracyMeters,
      locationVerified: a.locationVerified,
      passkeyVerified: !!a.credentialId,
      hasSelfie: !!a.selfieObjectKey,
      selfieMimeType: a.selfieMimeType,
      reviewNote: a.reviewNote,
      failureReason: a.failureReason,
    }));
  }

  async getAttemptSelfie(user: AuthUser, attemptId: string) {
    const attempt = await this.prisma.checkInAttempt.findUnique({
      where: { id: attemptId },
      include: { session: { select: { lecturerId: true } } },
    });
    if (!attempt || !attempt.selfieObjectKey) {
      throw new NotFoundException('Selfie evidence not found');
    }
    const privileged = ['ADMIN', 'ICT_ADMIN'].includes(user.roleName);
    if (!privileged && attempt.session.lecturerId !== user.id) {
      throw new ForbiddenException('Not authorised to view this selfie');
    }
    const buffer = await this.storage.getSelfie(attempt.selfieObjectKey);
    return { buffer, mimeType: attempt.selfieMimeType ?? 'image/jpeg' };
  }

  async approvePendingAttempt(user: AuthUser, attemptId: string, note?: string) {
    const attempt = await this.prisma.checkInAttempt.findUnique({
      where: { id: attemptId },
      include: { session: true },
    });
    if (!attempt) throw new NotFoundException('Check-in attempt not found');
    const privileged = ['ADMIN', 'ICT_ADMIN'].includes(user.roleName);
    if (!privileged && attempt.session.lecturerId !== user.id) {
      throw new ForbiddenException('Not authorised to review this check-in');
    }
    if (attempt.verificationState !== 'PENDING_REVIEW') {
      throw new BadRequestException(`Attempt is already ${attempt.verificationState}`);
    }
    if (!attempt.studentId) throw new BadRequestException('Attempt has no student reference');

    const existing = await this.prisma.attendanceRecord.findUnique({
      where: { sessionId_studentId: { sessionId: attempt.sessionId, studentId: attempt.studentId } },
    });
    if (existing) {
      throw new BadRequestException('Attendance record already exists for this student in this session');
    }

    const lateAfterMs = (attempt.session.lateAfterMinutes ?? 15) * 60_000;
    const referenceStart = attempt.session.openedAt ?? attempt.session.scheduledStart;
    const status =
      attempt.createdAt.getTime() > referenceStart.getTime() + lateAfterMs ? 'LATE' : 'PRESENT';

    const result = await this.prisma.$transaction(async (tx) => {
      const updatedAttempt = await tx.checkInAttempt.update({
        where: { id: attemptId },
        data: {
          result: 'SUCCESS',
          verificationState: 'VERIFIED',
          reviewedById: user.id,
          reviewedAt: new Date(),
          reviewNote: note?.trim() || attempt.reviewNote || 'Approved by lecturer',
        },
      });
      const record = await tx.attendanceRecord.create({
        data: {
          sessionId: attempt.sessionId,
          studentId: attempt.studentId!,
          status,
          source: 'CHECK_IN',
          checkInAttemptId: attemptId,
          correctedById: user.id,
          correctionReason: note?.trim() || 'pending_review_approved',
          correctedAt: new Date(),
        },
      });
      return { attempt: updatedAttempt, record };
    });

    await this.audit.record({
      actorId: user.id,
      action: 'attendance.pending_approved',
      entityType: 'CheckInAttempt',
      entityId: attemptId,
      metadata: { sessionId: attempt.sessionId, studentId: attempt.studentId, status, note },
    });

    this.realtime.emitCheckIn(attempt.sessionId, {
      studentId: attempt.studentId,
      status,
      at: new Date().toISOString(),
    });
    return result;
  }

  async rejectPendingAttempt(user: AuthUser, attemptId: string, reason: string) {
    if (!reason?.trim()) {
      throw new BadRequestException('A rejection reason is required');
    }
    const attempt = await this.prisma.checkInAttempt.findUnique({
      where: { id: attemptId },
      include: { session: true },
    });
    if (!attempt) throw new NotFoundException('Check-in attempt not found');
    const privileged = ['ADMIN', 'ICT_ADMIN'].includes(user.roleName);
    if (!privileged && attempt.session.lecturerId !== user.id) {
      throw new ForbiddenException('Not authorised to review this check-in');
    }
    if (attempt.verificationState !== 'PENDING_REVIEW') {
      throw new BadRequestException(`Attempt is already ${attempt.verificationState}`);
    }

    const updated = await this.prisma.checkInAttempt.update({
      where: { id: attemptId },
      data: {
        result: 'FAILED',
        verificationState: 'REJECTED',
        reviewedById: user.id,
        reviewedAt: new Date(),
        reviewNote: reason.trim(),
      },
    });
    await this.audit.record({
      actorId: user.id,
      action: 'attendance.pending_rejected',
      entityType: 'CheckInAttempt',
      entityId: attemptId,
      metadata: { sessionId: attempt.sessionId, studentId: attempt.studentId, reason },
    });
    this.realtime.emitToSession(attempt.sessionId, 'attendance:pending_resolved', {
      attemptId,
      verificationState: 'REJECTED',
    });
    return updated;
  }

  async approveAllValidForSession(user: AuthUser, sessionId: string) {
    const pending = await this.prisma.checkInAttempt.findMany({
      where: { sessionId, verificationState: 'PENDING_REVIEW' },
    });
    let approvedCount = 0;
    for (const item of pending) {
      try {
        await this.approvePendingAttempt(user, item.id, 'Batch approved valid pending verification');
        approvedCount += 1;
      } catch {
        // skip if duplicate or already processed
      }
    }
    return { approvedCount };
  }

  async correct(
    user: AuthUser,
    recordId: string,
    dto: { status: 'PRESENT' | 'LATE' | 'ABSENT' | 'EXCUSED'; reason: string },
  ) {
    if (!dto.reason?.trim()) {
      throw new BadRequestException('A reason is required for manual corrections');
    }
    const record = await this.prisma.attendanceRecord.findUnique({ where: { id: recordId } });
    if (!record) throw new NotFoundException('Attendance record not found');
    if (record.status === dto.status) {
      throw new BadRequestException('Record already has that status');
    }

    const updated = await this.prisma.attendanceRecord.update({
      where: { id: recordId },
      data: {
        status: dto.status,
        correctedById: user.id,
        correctionReason: dto.reason,
        correctedAt: new Date(),
      },
    });
    await this.audit.record({
      actorId: user.id,
      action: 'attendance.corrected',
      entityType: 'AttendanceRecord',
      entityId: recordId,
      metadata: {
        sessionId: record.sessionId,
        studentId: record.studentId,
        from: record.status,
        to: dto.status,
        reason: dto.reason,
      },
    });
    return updated;
  }
}
