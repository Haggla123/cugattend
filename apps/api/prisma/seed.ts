import { PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { randomToken, sha256 } from '../src/common/utils/crypto';

const prisma = new PrismaClient();

const PERMISSIONS = [
  'users.read', 'users.write', 'staff.read', 'staff.write', 'staff.admin.manage',
  'roles.read', 'roles.write',
  'students.read', 'students.write', 'students.manage',
  'lecturers.read', 'lecturers.write',
  'departments.read', 'departments.write',
  'campuses.read', 'campuses.write',
  'venues.read', 'venues.write',
  'courses.read', 'courses.write',
  'registrations.read', 'registrations.write',
  'sessions.read', 'sessions.write', 'sessions.manage',
  'attendance.read', 'attendance.correct',
  'devices.read', 'devices.manage', 'devices.request',
  'reports.read', 'audit.read',
] as const;

const ROLE_PERMISSIONS: Record<string, string[]> = {
  STUDENT: [
    'students.read', 'devices.request', 'registrations.read',
    'sessions.read', 'courses.read', 'attendance.read', 'reports.read',
  ],
  LECTURER: [
    'lecturers.read', 'students.read', 'courses.read', 'sessions.read',
    'sessions.write', 'sessions.manage', 'attendance.read', 'attendance.correct',
    'registrations.read', 'reports.read', 'venues.read', 'departments.read',
  ],
  ICT_ADMIN: [
    'users.read', 'students.read', 'students.write', 'students.manage',
    'staff.read', 'staff.write',
    'lecturers.read', 'lecturers.write', 'departments.read', 'departments.write',
    'campuses.read', 'campuses.write', 'venues.read', 'venues.write',
    'courses.read', 'courses.write', 'registrations.read', 'registrations.write',
    'sessions.read', 'attendance.read', 'devices.read', 'devices.manage',
    'reports.read', 'audit.read', 'roles.read',
  ],
  ADMIN: [...PERMISSIONS],
};

async function main() {
  // ---- Permissions & roles -------------------------------------------------
  for (const code of PERMISSIONS) {
    await prisma.permission.upsert({ where: { code }, update: {}, create: { code } });
  }
  const allPerms = await prisma.permission.findMany();
  const permByCode = new Map(allPerms.map((p) => [p.code, p.id]));

  for (const [name, codes] of Object.entries(ROLE_PERMISSIONS)) {
    const role = await prisma.role.upsert({
      where: { name },
      update: {},
      create: { name, description: `${name} role` },
    });
    await prisma.rolePermission.deleteMany({ where: { roleId: role.id } });
    await prisma.rolePermission.createMany({
      data: codes
        .filter((c) => permByCode.has(c))
        .map((c) => ({ roleId: role.id, permissionId: permByCode.get(c)! })),
    });
  }

  // ---- System Settings ------------------------------------------------------
  await prisma.systemSetting.upsert({
    where: { id: 'default' },
    update: {},
    create: {
      id: 'default',
      defaultQrRefreshSeconds: 30,
      defaultGeoRadiusMeters: 45,
      defaultLateAfterMinutes: 15,
      semesterReplacementLimit: 2,
      enforceWebAuthnPasskey: true,
      examEligibilityThresholdPct: 75,
      activeSemester: '2026/2027-SEM1',
    },
  });

  // ---- Campus & Departments -------------------------------------------------
  const campus = await prisma.campus.upsert({
    where: { code: 'FIAPRE' },
    update: { latitude: null, longitude: null, geoRadiusMeters: null },
    create: {
      code: 'FIAPRE',
      name: 'Fiapre Main Campus',
      address: 'Fiapre, Sunyani, Bono Region, Ghana',
      latitude: null,
      longitude: null,
      geoRadiusMeters: null,
    },
  });

  const deptCsc = await prisma.department.upsert({
    where: { code: 'CSC' },
    update: {},
    create: {
      code: 'CSC',
      name: 'Computer Science',
      faculty: 'Computing & Applied Sciences',
      campusId: campus.id,
    },
  });
  const deptMth = await prisma.department.upsert({
    where: { code: 'MTH' },
    update: {},
    create: {
      code: 'MTH',
      name: 'Mathematics',
      faculty: 'Computing & Applied Sciences',
      campusId: campus.id,
    },
  });
  const deptNur = await prisma.department.upsert({
    where: { code: 'NUR' },
    update: {},
    create: {
      code: 'NUR',
      name: 'Nursing & Midwifery',
      faculty: 'Health & Allied Sciences',
      campusId: campus.id,
    },
  });

  // ---- Venues (Demo coordinates marked for on-site calibration) ------------
  async function ensureVenue(
    name: string,
    roomNumber: string,
    capacity: number,
    radius: number,
    testOnly = false,
  ) {
    const existing = await prisma.venue.findFirst({ where: { name } });
    if (existing) {
      if (!testOnly && existing.calibrationStatus !== 'CALIBRATED') {
        return prisma.venue.update({
          where: { id: existing.id },
          data: { latitude: null, longitude: null, calibrationStatus: 'DEMO_PLACEHOLDER' },
        });
      }
      return existing;
    }
    return prisma.venue.create({
      data: {
        campusId: campus.id,
        name,
        roomNumber,
        capacity,
        latitude: testOnly ? 7.3491 : null,
        longitude: testOnly ? -2.3451 : null,
        geoRadiusMeters: radius,
        maxAccuracyMeters: 80,
        calibrationStatus: 'DEMO_PLACEHOLDER',
      },
    });
  }

  const hallB2 = await ensureVenue('Lecture Hall B2', 'B2', 150, 45);
  const ictAudA = await ensureVenue('ICT Auditorium A', 'AUD-A', 220, 50);
  const ictLab1 = await ensureVenue('ICT Lab 1', 'LAB-1', 100, 30);
  const testVenue = await ensureVenue('CUG Attend Demo Test Venue', 'DEMO-TEST', 20, 150, true);
  await ensureVenue('Nobel Hall A', 'A101', 120, 60);

  // ---- Users & Profiles -----------------------------------------------------
  const roleIds = new Map((await prisma.role.findMany()).map((r) => [r.name, r.id]));

  async function ensureUser(email: string, role: string) {
    return prisma.user.upsert({
      where: { email },
      update: role === 'STUDENT'
        ? { passwordHash: null }
        : { status: 'PENDING_ACTIVATION', passwordHash: null },
      create: {
        email,
        fullName: email.split('@')[0],
        status: role === 'STUDENT' ? 'ACTIVE' : 'PENDING_ACTIVATION',
        roleId: roleIds.get(role)!,
        passwordHash: null,
      },
    });
  }

  const ictUser = await ensureUser('ict.admin@cug.edu.gh', 'ICT_ADMIN');
  const lecturerUser = await ensureUser('kwame.osei@cug.edu.gh', 'LECTURER');
  const adminUser = await ensureUser('admin@cug.edu.gh', 'ADMIN');

  // Simple dashboard credentials are only for local/demo databases. Hosted
  // environments never receive these reusable passwords from the seed.
  const hostedEnvironment =
    process.env.NODE_ENV === 'production' ||
    process.env.VERCEL === '1' ||
    process.env.RENDER === 'true' ||
    Boolean(process.env.RENDER_SERVICE_ID);
  const allowDemoDashboardLogins =
    !hostedEnvironment && process.env.SEED_DEMO_STAFF_LOGINS === 'true';
  const demoDashboardPassword = process.env.CUG_DEMO_STAFF_PASSWORD ?? 'CUGdemo2026!';
  if (allowDemoDashboardLogins) {
    const passwordHash = await bcrypt.hash(demoDashboardPassword, 12);
    for (const user of [adminUser, ictUser, lecturerUser]) {
      await prisma.user.update({
        where: { id: user.id },
        data: { status: 'ACTIVE', passwordHash },
      });
    }
  }

  const lecturer = await prisma.lecturer.upsert({
    where: { staffNumber: 'L-0001' },
    update: {},
    create: {
      userId: lecturerUser.id,
      staffNumber: 'L-0001',
      firstName: 'Kwame',
      lastName: 'Mensah',
      title: 'Dr',
      departmentId: deptCsc.id,
      campusId: campus.id,
    },
  });

  // ---- Courses --------------------------------------------------------------
  async function ensureCourse(code: string, title: string, section: string, deptId: string, lecId?: string) {
    return prisma.course.upsert({
      where: { code },
      update: { lecturerId: lecId ?? lecturer.id, section },
      create: {
        code,
        title,
        section,
        credits: 3,
        semester: '2026/2027-SEM1',
        departmentId: deptId,
        lecturerId: lecId ?? lecturer.id,
      },
    });
  }

  const csc304 = await ensureCourse('CSC 304', 'Operating Systems', 'Section A', deptCsc.id);
  const csc312 = await ensureCourse('CSC 312', 'Database Systems', 'Section A', deptCsc.id);
  const csc401 = await ensureCourse('CSC 401', 'Compiler Construction', 'Section A', deptCsc.id);
  const csc202 = await ensureCourse('CSC 202', 'Data Structures & Algorithms', 'Section A', deptCsc.id);
  const csc101 = await ensureCourse('CSC101', 'Introduction to Computing', 'Section A', deptCsc.id);
  await ensureCourse('MTH101', 'Calculus I', 'Section A', deptMth.id);

  // ---- Demo Students --------------------------------------------------------
  async function ensureStudent(params: {
    email: string;
    studentNumber: string;
    firstName: string;
    lastName: string;
    program: string;
    yearLevel: number;
    deptId: string;
  }) {
    const user = await ensureUser(params.email, 'STUDENT');
    const student = await prisma.student.upsert({
      where: { studentNumber: params.studentNumber },
      update: {
        program: params.program,
        yearLevel: params.yearLevel,
        departmentId: params.deptId,
      },
      create: {
        userId: user.id,
        studentNumber: params.studentNumber,
        firstName: params.firstName,
        lastName: params.lastName,
        program: params.program,
        yearLevel: params.yearLevel,
        departmentId: params.deptId,
        campusId: campus.id,
      },
    });
    return { user, student };
  }

  const abena = await ensureStudent({
    email: 'abena.osei@cug.edu.gh',
    studentNumber: 'CUG/23/0418',
    firstName: 'Abena',
    lastName: 'Osei-Bonsu',
    program: 'BSc. Computer Science',
    yearLevel: 3,
    deptId: deptCsc.id,
  });

  const kofi = await ensureStudent({
    email: 'kofi.annan@cug.edu.gh',
    studentNumber: 'CUG/24/0192',
    firstName: 'Kofi',
    lastName: 'Annan-Mensah',
    program: 'BSc. Information Technology',
    yearLevel: 2,
    deptId: deptCsc.id,
  });

  const miriam = await ensureStudent({
    email: 'miriam.adjei@cug.edu.gh',
    studentNumber: 'CUG/26/0041',
    firstName: 'Miriam',
    lastName: 'Adjei',
    program: 'BSc. Nursing',
    yearLevel: 1,
    deptId: deptNur.id,
  });

  const emmanuel = await ensureStudent({
    email: 'emmanuel.boateng@cug.edu.gh',
    studentNumber: 'CUG/23/0592',
    firstName: 'Emmanuel',
    lastName: 'Boateng',
    program: 'BSc. Computer Science',
    yearLevel: 3,
    deptId: deptCsc.id,
  });

  const patricia = await ensureStudent({
    email: 'patricia.yeboah@cug.edu.gh',
    studentNumber: 'CUG/23/0714',
    firstName: 'Patricia',
    lastName: 'Yeboah',
    program: 'BSc. Computer Science',
    yearLevel: 3,
    deptId: deptCsc.id,
  });

  const daniel = await ensureStudent({
    email: 'daniel.owusu@cug.edu.gh',
    studentNumber: 'CUG/23/0805',
    firstName: 'Daniel',
    lastName: 'Owusu-Ansah',
    program: 'BSc. Computer Science',
    yearLevel: 3,
    deptId: deptCsc.id,
  });

  const ama = await ensureStudent({
    email: 'ama.mensah@cug.edu.gh',
    studentNumber: 'UG/2024/0001',
    firstName: 'Ama',
    lastName: 'Mensah',
    program: 'BSc. Computer Science',
    yearLevel: 2,
    deptId: deptCsc.id,
  });

  const kwabena = await ensureStudent({
    email: 'kwabena.boateng@cug.edu.gh',
    studentNumber: 'CUG/25/0101',
    firstName: 'Kwabena',
    lastName: 'Boateng',
    program: 'BSc. Computer Science',
    yearLevel: 2,
    deptId: deptCsc.id,
  });

  const akosua = await ensureStudent({
    email: 'akosua.mensah@cug.edu.gh',
    studentNumber: 'CUG/25/0202',
    firstName: 'Akosua',
    lastName: 'Mensah',
    program: 'BSc. Computer Science',
    yearLevel: 2,
    deptId: deptCsc.id,
  });

  const testStudent = await ensureStudent({
    email: 'demo.student@cug.edu.gh',
    studentNumber: 'CUG-TEST-001',
    firstName: 'CUG Attend Demo',
    lastName: 'Student',
    program: 'Demo Testing Only',
    yearLevel: 1,
    deptId: deptCsc.id,
  });

  // ---- Course Registrations -------------------------------------------------
  const enrollments: Array<{ studentId: string; courseId: string; semester: string }> = [
    { studentId: abena.student.id, courseId: csc304.id, semester: '2026/2027-SEM1' },
    { studentId: abena.student.id, courseId: csc312.id, semester: '2026/2027-SEM1' },
    { studentId: abena.student.id, courseId: csc401.id, semester: '2026/2027-SEM1' },
    { studentId: kofi.student.id, courseId: csc304.id, semester: '2026/2027-SEM1' },
    { studentId: kofi.student.id, courseId: csc202.id, semester: '2026/2027-SEM1' },
    { studentId: emmanuel.student.id, courseId: csc304.id, semester: '2026/2027-SEM1' },
    { studentId: patricia.student.id, courseId: csc304.id, semester: '2026/2027-SEM1' },
    { studentId: daniel.student.id, courseId: csc304.id, semester: '2026/2027-SEM1' },
    { studentId: miriam.student.id, courseId: csc101.id, semester: '2026/2027-SEM1' },
    { studentId: ama.student.id, courseId: csc101.id, semester: '2025/2026-SEM1' },
    { studentId: ama.student.id, courseId: csc304.id, semester: '2026/2027-SEM1' },
    { studentId: kwabena.student.id, courseId: csc304.id, semester: '2026/2027-SEM1' },
    { studentId: akosua.student.id, courseId: csc304.id, semester: '2026/2027-SEM1' },
    { studentId: testStudent.student.id, courseId: csc101.id, semester: '2026/2027-SEM1' },
    { studentId: testStudent.student.id, courseId: csc304.id, semester: '2026/2027-SEM1' },
  ];

  for (const e of enrollments) {
    await prisma.courseRegistration.upsert({
      where: {
        studentId_courseId_semester: {
          studentId: e.studentId,
          courseId: e.courseId,
          semester: e.semester,
        },
      },
      update: { status: 'ENROLLED' },
      create: e,
    });
  }

  const testCourse = await ensureCourse('CUG-DEMO-QR', 'CUG Attend QR Test Session', 'TEST ONLY', deptCsc.id);
  await prisma.courseRegistration.upsert({
    where: { studentId_courseId_semester: { studentId: testStudent.student.id, courseId: testCourse.id, semester: '2026/2027-SEM1' } },
    update: { status: 'ENROLLED' },
    create: { studentId: testStudent.student.id, courseId: testCourse.id, semester: '2026/2027-SEM1' },
  });

  // Dedicated OPEN sessions start with no attendance; the unique constraint remains authoritative.
  for (const title of ['TEST ONLY — First Time Binding', 'TEST ONLY — Returning Student']) {
    const now = new Date();
    const previousSessions = await prisma.attendanceSession.findMany({
      where: { courseId: testCourse.id, title, status: 'OPEN' },
      select: { id: true },
    });
    for (const previous of previousSessions) {
      await prisma.qrToken.updateMany({ where: { sessionId: previous.id, revokedAt: null }, data: { revokedAt: now, revokedById: lecturerUser.id } });
    }
    await prisma.attendanceSession.updateMany({
      where: { courseId: testCourse.id, title, status: 'OPEN' },
      data: { status: 'CLOSED', closedAt: now },
    });
    await prisma.attendanceSession.create({
      data: {
        courseId: testCourse.id,
        semester: '2026/2027-SEM1',
        lecturerId: lecturerUser.id,
        venueId: testVenue.id,
        title,
        scheduledStart: new Date(now.getTime() - 5 * 60_000),
        scheduledEnd: new Date(now.getTime() + 6 * 60 * 60_000),
        openedAt: now,
        status: 'OPEN',
        requirePasskey: true,
        requireLocation: true,
        requireSelfie: true,
        allowManualVerification: true,
      },
    });
  }

  // Each seed run issues fresh, session-bound ten-minute tokens for the isolated test student.
  const appUrl = (process.env.APP_URL ?? 'http://localhost:3000').replace(/\/+$/, '');
  const demoQrUrls: string[] = [];
  for (const [title, label] of [
    ['TEST ONLY — First Time Binding', 'First-time'],
    ['TEST ONLY — Returning Student', 'Returning-student'],
  ] as const) {
    const session = await prisma.attendanceSession.findFirst({
      where: { courseId: testCourse.id, title, status: 'OPEN' },
      orderBy: { createdAt: 'desc' },
    });
    if (!session) continue;
    const now = new Date();
    await prisma.qrToken.updateMany({
      where: { sessionId: session.id, revokedAt: null },
      data: { revokedAt: now, revokedById: lecturerUser.id },
    });
    const rawToken = randomToken(24);
    const expiresAt = new Date(Math.min(now.getTime() + 10 * 60_000, session.scheduledEnd.getTime() + 15 * 60_000));
    await prisma.qrToken.create({
      data: {
        sessionId: session.id,
        tokenHash: sha256(rawToken),
        expiresAt,
        createdById: lecturerUser.id,
      },
    });
    demoQrUrls.push(`  ${label} QR (${expiresAt.toISOString()}): ${appUrl}/dev/qr?token=${encodeURIComponent(rawToken)}&expires=${encodeURIComponent(expiresAt.toISOString())}`);
  }

  // ---- Demo Devices (note: synthetic WebAuthn credentials for demo display) -
  async function ensureDemoDevice(
    studentId: string,
    userId: string,
    credKey: string,
    deviceLabel: string,
    platform: string,
  ) {
    const existingCred = await prisma.webAuthnCredential.findUnique({
      where: { credentialId: credKey },
    });
    if (existingCred) {
      return prisma.studentDevice.findUnique({ where: { credentialId: existingCred.id } });
    }
    const cred = await prisma.webAuthnCredential.create({
      data: {
        userId,
        credentialId: credKey,
        publicKey: Buffer.from('demo-public-key-' + credKey).toString('base64url'),
        counter: BigInt(1),
        transports: ['internal'],
        status: 'ACTIVE',
        lastUsedAt: new Date(),
      },
    });
    return prisma.studentDevice.create({
      data: {
        studentId,
        userId,
        credentialId: cred.id,
        status: 'ACTIVE',
        deviceLabel,
        platform,
        backupState: 'Single-device (Not backed up)',
        boundAt: new Date(Date.now() - 30 * 86_400_000),
        activatedAt: new Date(Date.now() - 30 * 86_400_000),
      },
    });
  }

  const abenaDev = await ensureDemoDevice(
    abena.student.id,
    abena.user.id,
    'demo-cred-abena-0418',
    'Primary Smartphone (Abena)',
    'Android',
  );
  const kofiDev = await ensureDemoDevice(
    kofi.student.id,
    kofi.user.id,
    'demo-cred-kofi-0192',
    'Primary Smartphone (Kofi)',
    'iOS',
  );
  await ensureDemoDevice(
    emmanuel.student.id,
    emmanuel.user.id,
    'demo-cred-emmanuel-0592',
    'Primary Smartphone (Emmanuel)',
    'Android',
  );
  await ensureDemoDevice(
    patricia.student.id,
    patricia.user.id,
    'demo-cred-patricia-0714',
    'Primary Smartphone (Patricia)',
    'Android',
  );

  // Seed a revoked device for Akosua (CUG/25/0202) to demonstrate recovery handling
  const existingRevokedCred = await prisma.webAuthnCredential.findUnique({
    where: { credentialId: 'demo-cred-akosua-0202-revoked' },
  });
  if (!existingRevokedCred) {
    const revCred = await prisma.webAuthnCredential.create({
      data: {
        userId: akosua.user.id,
        credentialId: 'demo-cred-akosua-0202-revoked',
        publicKey: Buffer.from('demo-public-key-akosua-revoked').toString('base64url'),
        counter: BigInt(1),
        transports: ['internal'],
        status: 'REVOKED',
        revokedAt: new Date(Date.now() - 2 * 86_400_000),
      },
    });
    await prisma.studentDevice.create({
      data: {
        studentId: akosua.student.id,
        userId: akosua.user.id,
        credentialId: revCred.id,
        status: 'REVOKED',
        deviceLabel: 'Lost Smartphone (Akosua)',
        platform: 'Android',
        backupState: 'Single-device (Not backed up)',
        boundAt: new Date(Date.now() - 20 * 86_400_000),
        activatedAt: new Date(Date.now() - 20 * 86_400_000),
        revokedAt: new Date(Date.now() - 2 * 86_400_000),
        revokedById: ictUser.id,
        revokeReason: 'Reported lost — ICT recovery required',
      },
    });
  }

  // ---- Demo Replacement Requests --------------------------------------------
  const existingReq = await prisma.deviceReplacementRequest.findFirst({
    where: { studentId: kofi.student.id, status: 'PENDING' },
  });
  if (!existingReq && kofiDev) {
    await prisma.deviceReplacementRequest.create({
      data: {
        studentId: kofi.student.id,
        type: 'LOST_COMPROMISED',
        reason: 'Demo Data: Phone stolen off-campus; requesting urgent replacement.',
        status: 'PENDING',
        channel: 'ONLINE',
        oldDeviceId: kofiDev.id,
      },
    });
  }
  const abenaReq = await prisma.deviceReplacementRequest.findFirst({
    where: { studentId: abena.student.id, status: 'PENDING' },
  });
  if (!abenaReq && abenaDev) {
    await prisma.deviceReplacementRequest.create({
      data: {
        studentId: abena.student.id,
        type: 'NORMAL',
        reason: 'Demo Data: Upgraded to a new Android smartphone.',
        status: 'PENDING',
        channel: 'ONLINE',
        oldDeviceId: abenaDev.id,
      },
    });
  }

  // ---- Demo Live Session + Past Closed Session + Pending Cases --------------
  let liveSession = await prisma.attendanceSession.findFirst({
    where: { courseId: csc304.id, status: 'OPEN' },
  });
  if (!liveSession) {
    const now = Date.now();
    liveSession = await prisma.attendanceSession.create({
      data: {
        courseId: csc304.id,
        semester: '2026/2027-SEM1',
        lecturerId: lecturerUser.id,
        venueId: hallB2.id,
        title: 'Week 9: Deadlocks & Semaphores (Demo Session)',
        scheduledStart: new Date(now - 10 * 60_000),
        scheduledEnd: new Date(now + 4 * 60 * 60_000),
        openedAt: new Date(now - 10 * 60_000),
        status: 'OPEN',
        qrRefreshSeconds: 30,
        lateAfterMinutes: 15,
        requirePasskey: true,
        requireLocation: true,
        requireSelfie: true,
        allowManualVerification: true,
      },
    });
  }

  // Known active & expired demo QR tokens
  const activeDemoToken = 'DEMO-CSC304-LIVE';
  await prisma.qrToken.upsert({
    where: { tokenHash: sha256(activeDemoToken) },
    update: { expiresAt: new Date(Date.now() + 24 * 60 * 60_000), revokedAt: null },
    create: {
      sessionId: liveSession.id,
      tokenHash: sha256(activeDemoToken),
      expiresAt: new Date(Date.now() + 24 * 60 * 60_000),
      createdById: lecturerUser.id,
    },
  });

  const expiredDemoToken = 'DEMO-CSC304-EXPIRED';
  await prisma.qrToken.upsert({
    where: { tokenHash: sha256(expiredDemoToken) },
    update: {},
    create: {
      sessionId: liveSession.id,
      tokenHash: sha256(expiredDemoToken),
      expiresAt: new Date(Date.now() - 60 * 60_000),
      createdById: lecturerUser.id,
    },
  });

  // Seed one checked-in record + two pending review attempts for live session
  const patriciaRec = await prisma.attendanceRecord.findUnique({
    where: { sessionId_studentId: { sessionId: liveSession.id, studentId: patricia.student.id } },
  });
  if (!patriciaRec) {
    const attempt = await prisma.checkInAttempt.create({
      data: {
        sessionId: liveSession.id,
        studentId: patricia.student.id,
        result: 'SUCCESS',
        verificationState: 'VERIFIED',
        latitude: 7.34912,
        longitude: -2.34512,
        accuracyMeters: 8,
        locationVerified: true,
        locationDistanceMeters: 12,
      },
    });
    await prisma.attendanceRecord.create({
      data: {
        sessionId: liveSession.id,
        studentId: patricia.student.id,
        status: 'PRESENT',
        source: 'CHECK_IN',
        checkInAttemptId: attempt.id,
      },
    });
  }

  const emmanuelPending = await prisma.checkInAttempt.findFirst({
    where: { sessionId: liveSession.id, studentId: emmanuel.student.id, verificationState: 'PENDING_REVIEW' },
  });
  if (!emmanuelPending) {
    await prisma.checkInAttempt.create({
      data: {
        sessionId: liveSession.id,
        studentId: emmanuel.student.id,
        result: 'PENDING_REVIEW',
        verificationState: 'PENDING_REVIEW',
        failureReason: 'LOCATION_FAILED',
        manualVerificationRequested: true,
        reviewNote: 'Demo Data: GPS drift reported 52m outside Lecture Hall B2 boundary.',
        latitude: 7.3495,
        longitude: -2.3454,
        accuracyMeters: 14,
        locationVerified: false,
        locationDistanceMeters: 52,
      },
    });
  }

  const danielPending = await prisma.checkInAttempt.findFirst({
    where: { sessionId: liveSession.id, studentId: daniel.student.id, verificationState: 'PENDING_REVIEW' },
  });
  if (!danielPending) {
    await prisma.checkInAttempt.create({
      data: {
        sessionId: liveSession.id,
        studentId: daniel.student.id,
        result: 'PENDING_REVIEW',
        verificationState: 'PENDING_REVIEW',
        failureReason: 'LOCATION_FAILED',
        manualVerificationRequested: true,
        reviewNote: 'Demo Data: Sitting in back row, GPS jumping (118m reported).',
        latitude: 7.3501,
        longitude: -2.3457,
        accuracyMeters: 22,
        locationVerified: false,
        locationDistanceMeters: 118,
      },
    });
  }

  // Past closed session for history & reports
  let closedSession = await prisma.attendanceSession.findFirst({
    where: { courseId: csc312.id, status: 'CLOSED' },
  });
  if (!closedSession) {
    const yesterday = Date.now() - 86_400_000;
    closedSession = await prisma.attendanceSession.create({
      data: {
        courseId: csc312.id,
        semester: '2026/2027-SEM1',
        lecturerId: lecturerUser.id,
        venueId: ictLab1.id,
        title: 'Week 8: Relational Algebra & SQL Joins (Demo Session)',
        scheduledStart: new Date(yesterday),
        scheduledEnd: new Date(yesterday + 3600_000),
        openedAt: new Date(yesterday),
        closedAt: new Date(yesterday + 3600_000),
        status: 'CLOSED',
      },
    });
    await prisma.attendanceRecord.create({
      data: {
        sessionId: closedSession.id,
        studentId: abena.student.id,
        status: 'PRESENT',
        source: 'CHECK_IN',
      },
    });
  }

  // Seed initial audit log
  const existingAudit = await prisma.auditLog.count();
  if (existingAudit === 0) {
    await prisma.auditLog.createMany({
      data: [
        {
          actorId: ictUser.id,
          action: 'system.seeded',
          entityType: 'SystemSetting',
          entityId: 'default',
          metadata: { note: 'Demo data initialized for CUG Attend Fiapre Campus' },
        },
        {
          actorId: lecturerUser.id,
          action: 'session.opened',
          entityType: 'AttendanceSession',
          entityId: liveSession.id,
          metadata: { course: 'CSC 304', venue: 'Lecture Hall B2' },
        },
      ],
    });
  }

  void ictAudA;
  // eslint-disable-next-line no-console
  console.log('Seed complete (Demo Data).');
  console.log('  Dedicated test student: CUG-TEST-001 (CUG Attend Demo Student)');
  console.log('  Dedicated test course & venue: CUG-DEMO-QR / CUG Attend Demo Test Venue');
  console.log('  Test QR codes (each expires in 10 minutes):');
  for (const url of demoQrUrls) console.log(url);
  // eslint-disable-next-line no-console
  console.log('  Staff accounts require ICT provisioning or deployment-time bootstrap.');
  // eslint-disable-next-line no-console
  console.log('  Student attendance uses QR check-in and a registered-device passkey.');
  // eslint-disable-next-line no-console
  console.log('  Live Demo QR Token: DEMO-CSC304-LIVE');
  if (allowDemoDashboardLogins) {
    console.log('  Local dashboard demo sign-ins (staff portal: /login):');
    console.log(`    Admin:      admin@cug.edu.gh / ${demoDashboardPassword} -> /admin`);
    console.log(`    ICT Admin:  ict.admin@cug.edu.gh / ${demoDashboardPassword} -> /admin`);
    console.log(`    Lecturer:   kwame.osei@cug.edu.gh / ${demoDashboardPassword} -> /lecturer`);
  } else if (hostedEnvironment) {
    console.log('  Hosted environment detected: demo dashboard passwords were not created.');
  } else {
    console.log('  Demo dashboard passwords were not activated. Set SEED_DEMO_STAFF_LOGINS=true only for a local demo database.');
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
