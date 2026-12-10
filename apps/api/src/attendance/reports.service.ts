import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { AuthUser } from '../common/decorators/current-user.decorator';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class ReportsService {
  constructor(private readonly prisma: PrismaService) {}

  async lecturerOverview(user: AuthUser) {
    const privileged = ['ADMIN', 'ICT_ADMIN'].includes(user.roleName);
    const lecturer = await this.prisma.lecturer.findUnique({
      where: { userId: user.id },
      include: { department: true, campus: true },
    });

    const courses = await this.prisma.course.findMany({
      where: lecturer && !privileged ? { lecturerId: lecturer.id } : undefined,
      include: {
        department: { select: { id: true, code: true, name: true } },
        _count: { select: { registrations: true, sessions: true } },
      },
      orderBy: { code: 'asc' },
    });

    const sessions = await this.prisma.attendanceSession.findMany({
      where: !privileged ? { lecturerId: user.id } : undefined,
      include: {
        course: { select: { id: true, code: true, title: true, section: true } },
        venue: { select: { id: true, name: true, geoRadiusMeters: true } },
        _count: { select: { attendanceRecords: true, checkInAttempts: true } },
      },
      orderBy: { scheduledStart: 'desc' },
      take: 30,
    });

    const pendingCasesCount = await this.prisma.checkInAttempt.count({
      where: {
        verificationState: 'PENDING_REVIEW',
        ...(!privileged ? { session: { lecturerId: user.id } } : {}),
      },
    });

    const enrichedCourses = await Promise.all(
      courses.map(async (c) => {
        const enrolledCount = await this.prisma.courseRegistration.count({
          where: { courseId: c.id, status: 'ENROLLED' },
        });
        const courseRecords = await this.prisma.attendanceRecord.findMany({
          where: { session: { courseId: c.id } },
          select: { status: true },
        });
        const attended = courseRecords.filter(
          (r) => r.status === 'PRESENT' || r.status === 'LATE' || r.status === 'EXCUSED',
        ).length;
        const avgAttendancePct = courseRecords.length
          ? Math.round((attended / courseRecords.length) * 1000) / 10
          : 100;
        return {
          ...c,
          enrolledCount,
          sessionsCount: c._count.sessions,
          avgAttendancePct,
        };
      }),
    );

    const activeSessions = sessions.filter((s) => s.status === 'OPEN');
    const allRates = enrichedCourses.map((c) => c.avgAttendancePct);
    const weeklyAttendanceRate = allRates.length
      ? Math.round((allRates.reduce((a, b) => a + b, 0) / allRates.length) * 10) / 10
      : 0;

    return {
      lecturer,
      courses: enrichedCourses,
      activeSessions,
      recentSessions: sessions,
      pendingCasesCount,
      weeklyAttendanceRate,
    };
  }

  async lecturerCourseDetails(user: AuthUser, courseId: string, semester?: string) {
    const course = await this.prisma.course.findUnique({
      where: { id: courseId },
      include: {
        department: true,
        lecturer: { include: { user: { select: { email: true } } } },
      },
    });
    if (!course) throw new NotFoundException('Course not found');
    if (user.roleName === 'LECTURER' && course.lecturerId !== user.lecturerId) {
      throw new ForbiddenException('You can only view reports for your assigned courses.');
    }

    const [registrations, sessions] = await Promise.all([
      this.prisma.courseRegistration.findMany({
        where: { courseId, status: 'ENROLLED', ...(semester ? { semester } : {}) },
        include: {
          student: { select: { id: true, studentNumber: true, firstName: true, lastName: true, yearLevel: true } },
        },
        orderBy: { student: { studentNumber: 'asc' } },
      }),
      this.prisma.attendanceSession.findMany({
        where: { courseId, ...(semester ? { semester } : {}) },
        include: {
          venue: { select: { id: true, name: true } },
          _count: { select: { attendanceRecords: true } },
        },
        orderBy: { scheduledStart: 'desc' },
      }),
    ]);

    const records = await this.prisma.attendanceRecord.findMany({
      where: { session: { courseId, ...(semester ? { semester } : {}) } },
      select: { studentId: true, sessionId: true, status: true },
    });

    const enrolledStudents = registrations.map((reg) => {
      const stuRecords = records.filter((r) => r.studentId === reg.studentId);
      const attendedCount = stuRecords.filter(
        (r) => r.status === 'PRESENT' || r.status === 'LATE' || r.status === 'EXCUSED',
      ).length;
      const total = stuRecords.length;
      const attendancePct = total > 0 ? Math.round((attendedCount / total) * 100) : 100;
      return {
        student: reg.student,
        attendedCount,
        totalSessions: total,
        attendancePct,
      };
    });

    const enrichedSessions = await Promise.all(
      sessions.map(async (s) => {
        const presentCount = records.filter(
          (r) => r.sessionId === s.id && (r.status === 'PRESENT' || r.status === 'LATE'),
        ).length;
        const pendingCount = await this.prisma.checkInAttempt.count({
          where: { sessionId: s.id, verificationState: 'PENDING_REVIEW' },
        });
        return {
          ...s,
          presentCount,
          pendingCount,
          enrolledCount: registrations.length,
        };
      }),
    );

    return {
      course,
      enrolledStudents,
      sessions: enrichedSessions,
    };
  }

  async courseReport(
    user: AuthUser,
    query: { courseId?: string; semester?: string; studentNumber?: string },
  ) {
    const student = query.studentNumber
      ? await this.prisma.student.findFirst({
          where: { studentNumber: { equals: query.studentNumber.trim(), mode: 'insensitive' } },
          select: { id: true, studentNumber: true, firstName: true, lastName: true },
        })
      : null;
    if (query.studentNumber && !student) return [];

    const records = await this.prisma.attendanceRecord.findMany({
      where: {
        ...(student ? { studentId: student.id } : {}),
        session: {
          ...(query.courseId ? { courseId: query.courseId } : {}),
          ...(query.semester ? { semester: query.semester } : {}),
          ...(user.roleName === 'LECTURER' ? { lecturerId: user.id } : {}),
        },
      },
      select: {
        studentId: true,
        status: true,
        session: { select: { id: true, courseId: true, semester: true, scheduledStart: true } },
      },
    });

    const byCourse = new Map<
      string,
      {
        courseId: string;
        semester: string | null;
        PRESENT: number;
        LATE: number;
        ABSENT: number;
        EXCUSED: number;
        sessions: Set<string>;
        byStudent: Map<string, { attended: number; total: number }>;
      }
    >();

    for (const r of records) {
      const key = `${r.session.courseId}|${r.session.semester ?? ''}`;
      let agg = byCourse.get(key);
      if (!agg) {
        agg = {
          courseId: r.session.courseId,
          semester: r.session.semester,
          PRESENT: 0,
          LATE: 0,
          ABSENT: 0,
          EXCUSED: 0,
          sessions: new Set(),
          byStudent: new Map(),
        };
        byCourse.set(key, agg);
      }
      agg[r.status] += 1;
      agg.sessions.add(r.session.id);

      const stu = agg.byStudent.get(r.studentId) ?? { attended: 0, total: 0 };
      stu.total += 1;
      if (r.status === 'PRESENT' || r.status === 'LATE' || r.status === 'EXCUSED') {
        stu.attended += 1;
      }
      agg.byStudent.set(r.studentId, stu);
    }

    const courseIds = [...new Set([...byCourse.values()].map((a) => a.courseId))];
    const courses = await this.prisma.course.findMany({
      where: { id: { in: courseIds } },
      select: { id: true, code: true, title: true, section: true },
    });
    const courseMap = new Map(courses.map((c) => [c.id, c]));

    const setting = await this.prisma.systemSetting.findUnique({ where: { id: 'default' } });
    const threshold = setting?.examEligibilityThresholdPct ?? 75;

    return [...byCourse.values()].map((a) => {
      const total = a.PRESENT + a.LATE + a.ABSENT + a.EXCUSED;
      const attended = a.PRESENT + a.LATE + a.EXCUSED;
      let eligibleStudents = 0;
      let belowThresholdStudents = 0;
      for (const stu of a.byStudent.values()) {
        const pct = stu.total > 0 ? (stu.attended / stu.total) * 100 : 100;
        if (pct >= threshold) eligibleStudents += 1;
        else belowThresholdStudents += 1;
      }
      return {
        course: courseMap.get(a.courseId) ?? { id: a.courseId },
        student: student
          ? {
              studentNumber: student.studentNumber,
              fullName: `${student.firstName} ${student.lastName}`,
            }
          : null,
        semester: a.semester,
        sessions: a.sessions.size,
        counts: { PRESENT: a.PRESENT, LATE: a.LATE, ABSENT: a.ABSENT, EXCUSED: a.EXCUSED },
        totalRecords: total,
        attendanceRate: total ? Math.round((attended / total) * 1000) / 10 : 0,
        eligibleStudents,
        belowThresholdStudents,
        thresholdPct: threshold,
      };
    });
  }

  async studentReport(user: AuthUser, studentId: string, semester?: string) {
    const records = await this.prisma.attendanceRecord.findMany({
      where: {
        studentId,
        session: {
          ...(semester ? { semester } : {}),
          ...(user.roleName === 'LECTURER' ? { lecturerId: user.id } : {}),
        },
      },
      select: {
        status: true,
        session: { select: { id: true, courseId: true, semester: true, scheduledStart: true } },
      },
    });
    const byCourse = new Map<
      string,
      { courseId: string; PRESENT: number; LATE: number; ABSENT: number; EXCUSED: number; sessions: Set<string> }
    >();
    for (const r of records) {
      let agg = byCourse.get(r.session.courseId);
      if (!agg) {
        agg = { courseId: r.session.courseId, PRESENT: 0, LATE: 0, ABSENT: 0, EXCUSED: 0, sessions: new Set() };
        byCourse.set(r.session.courseId, agg);
      }
      agg[r.status] += 1;
      agg.sessions.add(r.session.id);
    }
    const courseIds = [...byCourse.keys()];
    const courses = await this.prisma.course.findMany({
      where: { id: { in: courseIds } },
      select: { id: true, code: true, title: true },
    });
    const courseMap = new Map(courses.map((c) => [c.id, c]));
    return [...byCourse.values()].map((a) => {
      const total = a.PRESENT + a.LATE + a.ABSENT + a.EXCUSED;
      const attended = a.PRESENT + a.LATE;
      return {
        course: courseMap.get(a.courseId) ?? { id: a.courseId },
        sessions: a.sessions.size,
        counts: { PRESENT: a.PRESENT, LATE: a.LATE, ABSENT: a.ABSENT, EXCUSED: a.EXCUSED },
        totalRecords: total,
        attendanceRate: total ? Math.round((attended / total) * 1000) / 10 : 0,
      };
    });
  }

  async ictOverview() {
    const now = new Date();
    const [
      activeStudentsCount,
      activeLecturersCount,
      activeCoursesCount,
      boundDevicesCount,
      pendingReplacementsCount,
      pendingInvitationsCount,
      liveSessionsCount,
      venuesCount,
      revokedDevicesCount,
      departments,
      records,
      recentActivity,
    ] = await Promise.all([
      this.prisma.student.count({ where: { status: 'ACTIVE' } }),
      this.prisma.lecturer.count({ where: { status: 'ACTIVE', user: { status: 'ACTIVE' } } }),
      this.prisma.course.count(),
      this.prisma.studentDevice.count({ where: { status: 'ACTIVE' } }),
      this.prisma.deviceReplacementRequest.count({ where: { status: 'PENDING' } }),
      this.prisma.staffInvitation.count({
        where: { acceptedAt: null, revokedAt: null, expiresAt: { gt: now } },
      }),
      this.prisma.attendanceSession.count({ where: { status: 'OPEN' } }),
      this.prisma.venue.count(),
      this.prisma.studentDevice.count({ where: { status: 'REVOKED' } }),
      this.prisma.department.findMany({
        include: {
          _count: { select: { students: true, courses: true, lecturers: true } },
        },
        orderBy: { name: 'asc' },
      }),
      this.prisma.attendanceRecord.findMany({
        select: {
          status: true,
          session: { select: { course: { select: { departmentId: true } } } },
        },
      }),
      this.prisma.auditLog.findMany({
        orderBy: { createdAt: 'desc' },
        take: 10,
        include: { actor: { select: { id: true, email: true, fullName: true } } },
      }),
    ]);

    const departmentBreakdown = departments.map((dept) => {
      const deptRecords = records.filter((r) => r.session.course.departmentId === dept.id);
      const attended = deptRecords.filter(
        (r) => r.status === 'PRESENT' || r.status === 'LATE' || r.status === 'EXCUSED',
      ).length;
      const attendanceRate = deptRecords.length
        ? Math.round((attended / deptRecords.length) * 1000) / 10
        : 100;
      return {
        id: dept.id,
        code: dept.code,
        name: dept.name,
        faculty: dept.faculty ?? dept.name,
        studentsCount: dept._count.students,
        coursesCount: dept._count.courses,
        lecturersCount: dept._count.lecturers,
        attendanceRate,
        totalRecords: deptRecords.length,
      };
    });

    return {
      kpis: {
        activeStudentsCount,
        activeLecturersCount,
        activeCoursesCount,
        boundDevicesCount,
        deviceBindingPct: activeStudentsCount
          ? Math.round((boundDevicesCount / activeStudentsCount) * 1000) / 10
          : 0,
        pendingReplacementsCount,
        pendingInvitationsCount,
        liveSessionsCount,
        venuesCount,
        revokedDevicesCount,
      },
      departmentBreakdown,
      recentActivity,
    };
  }

  async exportAttendanceCsv(
    user: AuthUser,
    query: { courseId?: string; sessionId?: string; semester?: string; studentNumber?: string },
  ) {
    const records = await this.prisma.attendanceRecord.findMany({
      where: {
        ...(query.studentNumber
          ? { student: { studentNumber: { equals: query.studentNumber.trim(), mode: 'insensitive' } } }
          : {}),
        session: {
          ...(query.sessionId ? { id: query.sessionId } : {}),
          ...(query.courseId ? { courseId: query.courseId } : {}),
          ...(query.semester ? { semester: query.semester } : {}),
          ...(user.roleName === 'LECTURER' ? { lecturerId: user.id } : {}),
        },
      },
      include: {
        student: { select: { studentNumber: true, firstName: true, lastName: true } },
        session: {
          include: {
            course: { select: { code: true, title: true, section: true } },
            venue: { select: { name: true } },
          },
        },
        checkInAttempt: { select: { locationDistanceMeters: true, locationVerified: true } },
      },
      orderBy: [{ session: { scheduledStart: 'desc' } }, { student: { studentNumber: 'asc' } }],
    });

    const totalsByStudent = new Map<string, { attended: number; total: number }>();
    for (const record of records) {
      const totals = totalsByStudent.get(record.studentId) ?? { attended: 0, total: 0 };
      totals.total += 1;
      if (record.status === 'PRESENT' || record.status === 'LATE' || record.status === 'EXCUSED') {
        totals.attended += 1;
      }
      totalsByStudent.set(record.studentId, totals);
    }

    const escapeCsv = (val: unknown) => {
      const s = String(val ?? '');
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };

    const header = [
      'Student ID',
      'Student Name',
      'Course Code',
      'Course Title',
      'Class / Section',
      'Semester',
      'Student Total Attended',
      'Student Total Sessions',
      'Session Topic',
      'Session Date',
      'Venue',
      'Status',
      'Source',
      'GPS Distance (m)',
      'Location Verified',
      'Correction Reason',
    ].join(',');

    const lines = records.map((r) =>
      [
        r.student.studentNumber,
        `${r.student.firstName} ${r.student.lastName}`,
        r.session.course.code,
        r.session.course.title,
        r.session.course.section ?? '',
        r.session.semester ?? '',
        totalsByStudent.get(r.studentId)?.attended ?? 0,
        totalsByStudent.get(r.studentId)?.total ?? 0,
        r.session.title ?? 'Lecture Session',
        r.session.scheduledStart.toISOString(),
        r.session.venue?.name ?? 'N/A',
        r.status,
        r.source,
        r.checkInAttempt?.locationDistanceMeters ?? '',
        r.checkInAttempt?.locationVerified ?? '',
        r.correctionReason ?? '',
      ]
        .map(escapeCsv)
        .join(','),
    );

    return [header, ...lines].join('\n');
  }
}
