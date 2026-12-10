/**
 * Integration tests for CUG Attend backend.
 *
 * Runs against real PostgreSQL + Redis (docker-compose). The WebAuthn
 * *cryptographic* verification is mocked (no authenticator hardware in CI);
 * everything else — challenges, single-use enforcement, device lifecycle,
 * check-in pipeline, RBAC, audit — exercises the real code paths.
 */
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import * as bcrypt from 'bcryptjs';
import { JwtService } from '@nestjs/jwt';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';

// ---------------------------------------------------------------------------
// Mock SimpleWebAuthn verification only (keep option generation real)
// ---------------------------------------------------------------------------
let mockCredentialId = 'cred-test-1';
let mockCounter = 0;

jest.mock('@simplewebauthn/server', () => {
  const actual = jest.requireActual('@simplewebauthn/server');
  return {
    ...actual,
    verifyRegistrationResponse: jest.fn(async () => ({
      verified: true,
      registrationInfo: {
        fmt: 'none',
        aaguid: '00000000-0000-0000-0000-000000000000',
        credential: {
          id: mockCredentialId,
          publicKey: new Uint8Array([1, 2, 3, 4]),
          counter: 0,
          transports: ['internal'],
        },
        credentialType: 'public-key',
        attestationObject: new Uint8Array(),
        userVerified: true,
        credentialDeviceType: 'singleDevice',
        credentialBackedUp: false,
        origin: 'http://localhost:3000',
      },
    })),
    verifyAuthenticationResponse: jest.fn(async () => {
      mockCounter += 1;
      return {
        verified: true,
        authenticationInfo: {
          credentialID: mockCredentialId,
          newCounter: mockCounter,
          userVerified: true,
          credentialDeviceType: 'singleDevice',
          credentialBackedUp: false,
          origin: 'http://localhost:3000',
          rpID: 'localhost',
        },
      };
    }),
  };
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
const api = (app: INestApplication) => request(app.getHttpServer());
const staffProvisioningTestId = Date.now().toString();

async function login(app: INestApplication, email: string, password: string) {
  const res = await api(app).post('/api/auth/login').send({ email, password }).expect(201);
  return res.body.accessToken as string;
}

const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

describe('CUG Attend backend (integration)', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  let adminToken: string;
  let ictToken: string;
  let lecturerToken: string;
  let studentToken: string;
  let studentId: string;
  let studentUserId: string;
  let lecturerUserId: string;
  let courseId: string;
  let reportCourseId: string;
  let venueId: string;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
    );
    await app.init();
    prisma = app.get(PrismaService);

    // Test-only identities are created here so database seeds never contain
    // reusable staff credentials.
    const testPasswordHash = await bcrypt.hash('TestOnly@2026', 10);
    const roles = await prisma.role.findMany({ where: { name: { in: ['ADMIN', 'ICT_ADMIN', 'LECTURER'] } } });
    for (const role of roles) {
      const email = role.name === 'ADMIN' ? 'admin@cug.edu.gh' : role.name === 'ICT_ADMIN' ? 'ict.admin@cug.edu.gh' : 'kwame.osei@cug.edu.gh';
      await prisma.user.upsert({ where: { email }, update: { passwordHash: testPasswordHash, status: 'ACTIVE' }, create: { email, passwordHash: testPasswordHash, status: 'ACTIVE', roleId: role.id } });
    }

    adminToken = await login(app, 'admin@cug.edu.gh', 'TestOnly@2026');
    ictToken = await login(app, 'ict.admin@cug.edu.gh', 'TestOnly@2026');
    lecturerToken = await login(app, 'kwame.osei@cug.edu.gh', 'TestOnly@2026');
    const student = await prisma.student.findUniqueOrThrow({
      where: { studentNumber: 'UG/2024/0001' },
      include: { user: true },
    });
    studentId = student.id;
    studentUserId = student.userId;
    studentToken = await app.get(JwtService).signAsync({
      sub: student.userId,
      tv: student.user.tokenVersion,
    });
    const lecturer = await prisma.lecturer.findFirstOrThrow({ include: { user: true } });
    lecturerUserId = lecturer.user.id;
    courseId = (await prisma.course.findUniqueOrThrow({ where: { code: 'CSC101' } })).id;
    reportCourseId = (await prisma.course.findUniqueOrThrow({ where: { code: 'CSC 304' } })).id;
    venueId = (await prisma.venue.findFirstOrThrow({ where: { name: 'Nobel Hall A' } })).id;

    // A second enrolled student who never checks in → ABSENT on close.
    const role = await prisma.role.findUniqueOrThrow({ where: { name: 'STUDENT' } });
    const user2 = await prisma.user.upsert({
      where: { email: 'kojo.appiah@cug.edu.gh' },
      update: {},
      create: { email: 'kojo.appiah@cug.edu.gh', passwordHash: 'x', roleId: role.id },
    });
    const student2 = await prisma.student.upsert({
      where: { studentNumber: 'UG/2024/0002' },
      update: {},
      create: {
        userId: user2.id,
        studentNumber: 'UG/2024/0002',
        firstName: 'Kojo',
        lastName: 'Appiah',
        departmentId: student.departmentId,
        campusId: student.campusId,
      },
    });
    await prisma.courseRegistration.upsert({
      where: {
        studentId_courseId_semester: {
          studentId: student2.id,
          courseId,
          semester: '2025/2026-SEM1',
        },
      },
      update: { status: 'ENROLLED' },
      create: { studentId: student2.id, courseId, semester: '2025/2026-SEM1' },
    });
  }, 60_000);

  afterAll(async () => {
    await prisma.user.updateMany({
      where: { email: { in: ['admin@cug.edu.gh', 'ict.admin@cug.edu.gh', 'kwame.osei@cug.edu.gh'] } },
      data: { status: 'PENDING_ACTIVATION', passwordHash: null, tokenVersion: { increment: 1 } },
    });
    await prisma.user.updateMany({
      where: { email: { in: [
        `provisioned.${staffProvisioningTestId}@cug.edu.gh`,
        `authorized.${staffProvisioningTestId}@cug.edu.gh`,
      ] } },
      data: { status: 'DISABLED', passwordHash: null, tokenVersion: { increment: 1 } },
    });
    await app.close();
  });

  // -------------------------------------------------------------------------
  // Auth & RBAC
  // -------------------------------------------------------------------------
  describe('auth & RBAC', () => {
    it('rejects invalid login', async () => {
      await api(app)
        .post('/api/auth/login')
        .send({ email: 'ama.mensah@cug.edu.gh', password: 'wrong-password' })
        .expect(401);
    });

    it('does not allow student ID or password login and requires passkey-scoped history access', async () => {
      await api(app)
        .post('/api/auth/login')
        .send({ email: 'ama.mensah@cug.edu.gh', password: 'Student@2026' })
        .expect(401);
      await api(app).get('/api/attendance/mine').set(auth(studentToken)).expect(401);
    });

    it('returns the caller profile via /auth/me', async () => {
      const res = await api(app).get('/api/auth/me').set(auth(studentToken)).expect(200);
      expect(res.body.studentId).toBe(studentId);
    });

    it('forbids students from creating attendance sessions', async () => {
      await api(app)
        .post('/api/sessions')
        .set(auth(studentToken))
        .send({
          courseId,
          venueId,
          scheduledStart: new Date().toISOString(),
          scheduledEnd: new Date(Date.now() + 3600_000).toISOString(),
        })
        .expect(403);
    });

    it('forbids students from issuing device authorisations', async () => {
      await api(app)
        .post('/api/devices/authorizations')
        .set(auth(studentToken))
        .send({ studentId })
        .expect(403);
    });

    it('lets ICT admins issue device authorisations', async () => {
      const res = await api(app)
        .post('/api/devices/authorizations')
        .set(auth(ictToken))
        .send({ studentId })
        .expect(201);
      expect(res.body.code).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
      expect(res.body.expiresAt).toBeTruthy();
    });

    it('filters lecturer attendance reports by course, semester, and student', async () => {
      const params = new URLSearchParams({
        courseId: reportCourseId,
        semester: '2026/2027-SEM1',
        studentNumber: 'CUG/23/0714',
      });
      const report = await api(app)
        .get(`/api/reports/attendance?${params}`)
        .set(auth(lecturerToken))
        .expect(200);

      expect(report.body).toHaveLength(1);
      expect(report.body[0].student.studentNumber).toBe('CUG/23/0714');
      expect(report.body[0].course.id).toBe(reportCourseId);
      expect(report.body[0].semester).toBe('2026/2027-SEM1');
      expect(report.body[0].totalRecords).toBeGreaterThan(0);

      const exportResponse = await api(app)
        .get(`/api/reports/attendance/export?${params}`)
        .set(auth(lecturerToken))
        .expect(200);
      expect(exportResponse.text).toContain('Student Total Attended');
      expect(exportResponse.text).toContain('CUG/23/0714');
    });
  });

  describe('staff provisioning and recovery', () => {
    const suffix = staffProvisioningTestId;
    const lecturerEmail = `provisioned.${suffix}@cug.edu.gh`;
    const adminEmail = `authorized.${suffix}@cug.edu.gh`;
    const initialPassword = 'TestStaff@2026';

    it('lets ICT provision a lecturer and activate the one-time invitation', async () => {
      await api(app).post('/api/staff').set(auth(ictToken)).send({
        fullName: 'Unverified Domain Lecturer',
        email: `unverified.${suffix}@example.invalid`,
        staffNumber: `QA-X-${suffix}`,
        role: 'LECTURER',
      }).expect(400);

      const created = await api(app).post('/api/staff').set(auth(ictToken)).send({
        fullName: 'Provisioned Test Lecturer',
        email: lecturerEmail,
        staffNumber: `QA-${suffix}`,
        role: 'LECTURER',
      }).expect(201);

      expect(created.body.staff.status).toBe('PENDING_ACTIVATION');
      expect(created.body.invitation.emailDelivered).toBe(false);
      expect(created.body.invitation.activationLink).toContain('/activate-account?token=');

      const token = new URL(created.body.invitation.activationLink).searchParams.get('token');
      expect(token).toBeTruthy();
      await api(app).get('/api/auth/invitations/validate').query({ token }).expect(200).expect(({ body }) => {
        expect(body.valid).toBe(true);
        expect(body.maskedEmail).toContain('@cug.edu.gh');
      });

      await api(app).post('/api/auth/invitations/accept').send({ token, password: initialPassword }).expect(201);
      await api(app).post('/api/auth/invitations/accept').send({ token, password: initialPassword }).expect(400);
      const tokenLogin = await login(app, lecturerEmail, initialPassword);
      const profile = await api(app).get('/api/auth/me').set(auth(tokenLogin)).expect(200);
      expect(profile.body.role).toBe('LECTURER');
    });

    it('restricts administrator role assignment to a privileged ICT user', async () => {
      await api(app).post('/api/users').set(auth(ictToken)).send({
        email: `legacy.${suffix}@cug.edu.gh`,
        password: 'LegacyStaff@2026',
        role: 'ADMIN',
      }).expect(403);

      await api(app).post('/api/staff').set(auth(ictToken)).send({
        fullName: 'Unauthorized Administrator',
        email: `blocked.${suffix}@cug.edu.gh`,
        staffNumber: `BLOCK-${suffix}`,
        role: 'ICT_ADMIN',
      }).expect(403);

      const created = await api(app).post('/api/staff').set(auth(adminToken)).send({
        fullName: 'Authorized Test Administrator',
        email: adminEmail,
        staffNumber: `ICT-${suffix}`,
        role: 'ICT_ADMIN',
      }).expect(201);
      expect(created.body.staff.role.name).toBe('ICT_ADMIN');
      expect(created.body.staff.status).toBe('PENDING_ACTIVATION');

      await api(app).patch(`/api/users/${created.body.staff.id}`).set(auth(adminToken)).send({
        status: 'ACTIVE',
        password: 'BypassActivation@2026',
      }).expect(400);
    });

    it('uses generic forgot-password replies and revokes access when a reset link is used', async () => {
      const account = await prisma.user.findUniqueOrThrow({ where: { email: lecturerEmail } });
      const activeToken = await login(app, lecturerEmail, initialPassword);
      const missing = await api(app).post('/api/auth/forgot-password').send({ email: 'missing@example.invalid' }).expect(201);
      const existing = await api(app).post('/api/auth/forgot-password').send({ email: lecturerEmail }).expect(201);
      expect(existing.body).toEqual(missing.body);

      const reset = await api(app).post(`/api/staff/${account.id}/password-reset`).set(auth(adminToken)).expect(201);
      expect(reset.body.emailDelivered).toBe(false);
      const token = new URL(reset.body.resetLink).searchParams.get('token');
      await api(app).get('/api/auth/password-reset/validate').query({ token }).expect(200).expect(({ body }) => expect(body.valid).toBe(true));
      await api(app).post('/api/auth/reset-password').send({ token, password: 'UpdatedStaff@2026' }).expect(201);
      await api(app).post('/api/auth/reset-password').send({ token, password: 'AnotherStaff@2026' }).expect(400);
      await api(app).get('/api/auth/me').set(auth(activeToken)).expect(401);
      await login(app, lecturerEmail, 'UpdatedStaff@2026');
    });
  });

  // -------------------------------------------------------------------------
  // WebAuthn device binding
  // -------------------------------------------------------------------------
  describe('webauthn device binding', () => {
    let authzCode: string;

    it('ICT issues a registration authorisation', async () => {
      const res = await api(app)
        .post('/api/devices/authorizations')
        .set(auth(ictToken))
        .send({ studentId })
        .expect(201);
      authzCode = res.body.code;
    });

    it('rejects registration options with an invalid code', async () => {
      await api(app)
        .post('/api/webauthn/register/options')
        .set(auth(studentToken))
        .send({ authorizationCode: 'AAAA-BBBB' })
        .expect(401);
    });

    it('generates registration options with a valid code', async () => {
      const res = await api(app)
        .post('/api/webauthn/register/options')
        .set(auth(studentToken))
        .send({ authorizationCode: authzCode })
        .expect(201);
      expect(res.body.challenge).toBeTruthy();
      expect(res.body.rp.id).toBe('localhost');
    });

    it('verifies registration and activates the device', async () => {
      mockCredentialId = 'cred-test-1';
      const res = await api(app)
        .post('/api/webauthn/register/verify')
        .set(auth(studentToken))
        .send({
          response: { id: 'cred-test-1', rawId: 'cred-test-1', type: 'public-key', response: {} },
          platform: 'Android',
        })
        .expect(201);
      expect(res.body.status).toBe('ACTIVE');
      expect(res.body.deviceId).toBeTruthy();
    });

    it('rejects replayed registration challenge', async () => {
      // Authorisation is now consumed; a second verify has no pending challenge.
      await api(app)
        .post('/api/webauthn/register/verify')
        .set(auth(studentToken))
        .send({ response: { id: 'x', rawId: 'x', type: 'public-key', response: {} } })
        .expect(400);
    });

    it('generates authentication options for the bound device', async () => {
      const res = await api(app)
        .post('/api/webauthn/authenticate/options')
        .set(auth(studentToken))
        .send({})
        .expect(201);
      expect(res.body.challenge).toBeTruthy();
      expect(res.body.allowCredentials.length).toBe(1);
    });

    it('rejects authentication verify with no pending challenge (replay/expiry)', async () => {
      // Consume options once, then try to verify twice.
      await api(app)
        .post('/api/webauthn/authenticate/options')
        .set(auth(studentToken))
        .send({});
      await api(app)
        .post('/api/webauthn/authenticate/verify')
        .set(auth(studentToken))
        .send({ response: { id: 'cred-test-1', rawId: 'cred-test-1', type: 'public-key', response: {} } })
        .expect(201);
      // Second verify — challenge was single-use.
      await api(app)
        .post('/api/webauthn/authenticate/verify')
        .set(auth(studentToken))
        .send({ response: { id: 'cred-test-1', rawId: 'cred-test-1', type: 'public-key', response: {} } })
        .expect(401);
    });
  });

  // -------------------------------------------------------------------------
  // Attendance session + check-in
  // -------------------------------------------------------------------------
  describe('attendance check-in', () => {
    let sessionId: string;
    let qrToken: string;

    it('lecturer creates a session', async () => {
      const res = await api(app)
        .post('/api/sessions')
        .set(auth(lecturerToken))
        .send({
          courseId,
          semester: '2025/2026-SEM1',
          venueId,
          scheduledStart: new Date(Date.now() - 60_000).toISOString(),
          scheduledEnd: new Date(Date.now() + 3600_000).toISOString(),
          lateAfterMinutes: 10,
          requireLocation: true,
          requireSelfie: false,
        })
        .expect(201);
      sessionId = res.body.id;
      expect(res.body.lecturerId).toBe(lecturerUserId);
    });

    it('opens the session and issues a QR token', async () => {
      await api(app).post(`/api/sessions/${sessionId}/open`).set(auth(lecturerToken)).expect(201);
      const res = await api(app).post(`/api/sessions/${sessionId}/qr`).set(auth(lecturerToken)).expect(201);
      qrToken = res.body.token;
      expect(res.body.checkInUrl).toBe(`/check-in/${qrToken}`);
    });

    it('validates the QR token', async () => {
      const res = await api(app).get(`/api/qr/${qrToken}/validate`).set(auth(studentToken)).expect(200);
      expect(res.body.valid).toBe(true);
      expect(res.body.session.course.code).toBe('CSC101');
    });

    it('rejects check-in with an invalid QR token', async () => {
      await api(app).post('/api/webauthn/authenticate/options').set(auth(studentToken)).send({});
      const res = await api(app)
        .post('/api/check-in/not-a-real-token')
        .set(auth(studentToken))
        .send({ response: { id: 'cred-test-1', response: {} } })
        .expect(201);
      expect(res.body.result).toBe('FAILED');
      expect(res.body.failureReason).toBe('INVALID_QR_TOKEN');
    });

    it('records a successful PRESENT check-in', async () => {
      await api(app).post('/api/webauthn/authenticate/options').set(auth(studentToken)).send({});
      const res = await api(app)
        .post(`/api/check-in/${qrToken}`)
        .set(auth(studentToken))
        .send({
          response: { id: 'cred-test-1', rawId: 'cred-test-1', type: 'public-key', response: {} },
          location: { latitude: 5.651, longitude: -0.186, accuracyMeters: 10 },
        })
        .expect(201);
      expect(['PRESENT', 'LATE']).toContain(res.body.result);
    });

    it('rejects duplicate attendance for the same session', async () => {
      await api(app).post('/api/webauthn/authenticate/options').set(auth(studentToken)).send({});
      const res = await api(app)
        .post(`/api/check-in/${qrToken}`)
        .set(auth(studentToken))
        .send({
          response: { id: 'cred-test-1', rawId: 'cred-test-1', type: 'public-key', response: {} },
          location: { latitude: 5.651, longitude: -0.186, accuracyMeters: 10 },
        })
        .expect(201);
      expect(res.body.result).toBe('FAILED');
      expect(res.body.failureReason).toBe('DUPLICATE_ATTENDANCE');
    });

    it('keeps failed attempts separate from attendance records', async () => {
      const records = await api(app)
        .get(`/api/attendance/records?sessionId=${sessionId}&studentId=${studentId}`)
        .set(auth(adminToken))
        .expect(200);
      expect(records.body.items).toHaveLength(1);
      expect(records.body.items[0].status).toMatch(/PRESENT|LATE/);

      const attempts = await prisma.checkInAttempt.findMany({ where: { sessionId } });
      expect(attempts.filter((a) => a.result === 'FAILED').length).toBeGreaterThanOrEqual(1);
    });

    it('closing the session marks absent students and revokes QR tokens', async () => {
      await api(app).post(`/api/sessions/${sessionId}/close`).set(auth(lecturerToken)).expect(201);
      const records = await api(app)
        .get(`/api/attendance/records?sessionId=${sessionId}`)
        .set(auth(adminToken))
        .expect(200);
      const statuses = records.body.items.map((r: { status: string }) => r.status);
      expect(statuses).toContain('ABSENT'); // seeded course has only one enrolled student? add check below
      const validate = await api(app).get(`/api/qr/${qrToken}/validate`).set(auth(studentToken)).expect(200);
      expect(validate.body.valid).toBe(false);
    });

    it('requires a reason for manual corrections', async () => {
      const record = await prisma.attendanceRecord.findFirstOrThrow({ where: { sessionId } });
      await api(app)
        .post(`/api/attendance/records/${record.id}/correct`)
        .set(auth(lecturerToken))
        .send({ status: 'EXCUSED', reason: '' })
        .expect(400);
      const ok = await api(app)
        .post(`/api/attendance/records/${record.id}/correct`)
        .set(auth(lecturerToken))
        .send({ status: 'EXCUSED', reason: 'Medical note verified by dean' })
        .expect(201);
      expect(ok.body.status).toBe('EXCUSED');
      expect(ok.body.correctedById).toBeTruthy();
    });
  });

  // -------------------------------------------------------------------------
  // Device replacement & emergency revocation
  // -------------------------------------------------------------------------
  describe('device replacement', () => {
    it('student requests an online replacement', async () => {
      const res = await api(app)
        .post('/api/devices/replacement-requests')
        .set(auth(studentToken))
        .send({ type: 'NORMAL', reason: 'Old phone screen broken' })
        .expect(201);
      expect(res.body.status).toBe('PENDING');
    });

    it('ICT approves and receives a new authorisation code', async () => {
      const list = await api(app)
        .get('/api/devices/replacement-requests?status=PENDING')
        .set(auth(ictToken))
        .expect(200);
      const req = list.body.find((r: { studentId: string }) => r.studentId === studentId);
      const res = await api(app)
        .post(`/api/devices/replacement-requests/${req.id}/approve`)
        .set(auth(ictToken))
        .send({ note: 'Verified student ID' })
        .expect(201);
      expect(res.body.authorization.code).toBeTruthy();
      // Old device stays ACTIVE until new registration succeeds.
      const devices = await prisma.studentDevice.findMany({ where: { studentId } });
      expect(devices.find((d) => d.status === 'ACTIVE')).toBeTruthy();
    });

    it('new registration completes the swap atomically', async () => {
      const pending = await prisma.deviceReplacementRequest.findFirstOrThrow({
        where: { studentId, status: 'APPROVED' },
      });
      const authz = await prisma.deviceAuthorization.findFirstOrThrow({
        where: { studentId, usedAt: null },
        orderBy: { createdAt: 'desc' },
      });
      // Recover the raw code is impossible (hashed) — instead approve flow returned it;
      // simulate by reading the code from the notification body.
      const notif = await prisma.notification.findFirstOrThrow({
        where: { userId: studentUserId, title: 'Device replacement approved' },
        orderBy: { createdAt: 'desc' },
      });
      const code = /Authorisation code: ([A-Z0-9-]+)/.exec(notif.body ?? '')?.[1];
      expect(code).toBeTruthy();

      mockCredentialId = 'cred-test-2';
      await api(app)
        .post('/api/webauthn/register/options')
        .set(auth(studentToken))
        .send({ authorizationCode: code })
        .expect(201);
      const res = await api(app)
        .post('/api/webauthn/register/verify')
        .set(auth(studentToken))
        .send({ response: { id: 'cred-test-2', rawId: 'cred-test-2', type: 'public-key', response: {} } })
        .expect(201);
      expect(res.body.replacementCompleted).toBe(true);

      const devices = await prisma.studentDevice.findMany({
        where: { studentId },
        include: { credential: true },
      });
      const active = devices.filter((d) => d.status === 'ACTIVE');
      expect(active).toHaveLength(1);
      const old = devices.find((d) => d.id !== active[0].id);
      expect(old?.status).toBe('REPLACED');
      expect(old?.credential.status).toBe('REVOKED');

      const req = await prisma.deviceReplacementRequest.findUnique({ where: { id: pending.id } });
      expect(req?.status).toBe('COMPLETED');
      void authz;
    });

    it('emergency revocation kills device + credential immediately', async () => {
      const device = await prisma.studentDevice.findFirstOrThrow({
        where: { studentId, status: 'ACTIVE' },
      });
      await api(app)
        .post(`/api/devices/${device.id}/emergency-revoke`)
        .set(auth(ictToken))
        .send({ reason: 'Device reported stolen' })
        .expect(201);

      const updated = await prisma.studentDevice.findUniqueOrThrow({ where: { id: device.id } });
      expect(updated.status).toBe('REVOKED');
      const cred = await prisma.webAuthnCredential.findUniqueOrThrow({
        where: { id: updated.credentialId },
      });
      expect(cred.status).toBe('REVOKED');

      const audit = await prisma.auditLog.findFirst({
        where: { action: 'device.emergency_revoked', entityId: device.id },
      });
      expect(audit).toBeTruthy();
      expect(audit?.actorId).toBeTruthy();
    });

    it('revoked credential cannot authenticate', async () => {
      await api(app).post('/api/webauthn/authenticate/options').set(auth(studentToken)).send({});
      // All credentials are revoked now — options should fail.
      await api(app)
        .post('/api/webauthn/authenticate/options')
        .set(auth(studentToken))
        .send({})
        .expect(403);
    });
  });

  // -------------------------------------------------------------------------
  // Audit
  // -------------------------------------------------------------------------
  describe('audit', () => {
    it('records device binding and attendance events', async () => {
      const logs = await api(app).get('/api/audit-logs?take=200').set(auth(adminToken)).expect(200);
      const actions = logs.body.items.map((l: { action: string }) => l.action);
      expect(actions).toContain('device.authorization_created');
      expect(actions).toContain('webauthn.register');
      expect(actions).toContain('attendance.check_in');
      expect(actions).toContain('session.opened');
      expect(actions).toContain('session.closed');
    });

    it('forbids non-privileged roles from reading audit logs', async () => {
      await api(app).get('/api/audit-logs').set(auth(studentToken)).expect(403);
    });
  });

  // -------------------------------------------------------------------------
  // QR-First Public Flow, Pending Verification, S3 Selfie, Settings & Imports
  // -------------------------------------------------------------------------
  describe("QR-first check-in, pending verification, imports & settings", () => {
    it("allows ICT admin to read and update system settings", async () => {
      const getRes = await api(app).get("/api/settings").set(auth(ictToken)).expect(200);
      expect(getRes.body.defaultQrRefreshSeconds).toBeDefined();

      const patchRes = await api(app)
        .patch("/api/settings")
        .set(auth(ictToken))
        .send({ defaultGeoRadiusMeters: 50, semesterReplacementLimit: 3 })
        .expect(200);
      expect(patchRes.body.defaultGeoRadiusMeters).toBe(50);
      expect(patchRes.body.semesterReplacementLimit).toBe(3);
    });

    it("supports CSV/JSON bulk import for students and registrations", async () => {
      const impStu = await api(app)
        .post("/api/imports/students")
        .set(auth(ictToken))
        .send({
          rows: [
            {
              studentNumber: "CUG/26/9901",
              firstName: "Esi",
              lastName: "Tetteh",
              program: "BSc. Computer Science",
              yearLevel: "1",
              departmentCode: "CSC",
            },
          ],
        })
        .expect(201);
      expect(impStu.body.created).toBe(1);

      const impReg = await api(app)
        .post("/api/imports/registrations")
        .set(auth(ictToken))
        .send({
          rows: [
            {
              studentNumber: "CUG/26/9901",
              courseCode: "CSC101",
              semester: "2026/2027-SEM1",
            },
          ],
        })
        .expect(201);
      expect(impReg.body.created).toBe(1);
    });

    it("runs QR-first eligibility -> WebAuthn -> pending verification -> S3 selfie -> lecturer approve", async () => {
      const valRes = await api(app).get("/api/qr/DEMO-CSC304-LIVE/validate").expect(200);
      expect(valRes.body.valid).toBe(true);
      expect(valRes.body.session.course.code).toBe("CSC 304");

      const eligOk = await api(app)
        .post("/api/check-in/DEMO-CSC304-LIVE/eligibility")
        .send({ studentNumber: "CUG/23/0418" })
        .expect(201);
      expect(eligOk.body.eligible).toBe(true);
      expect(eligOk.body.student.studentNumber).toBe("CUG/23/0418");

      const eligBad = await api(app)
        .post("/api/check-in/DEMO-CSC304-LIVE/eligibility")
        .send({ studentNumber: "CUG/00/0000" })
        .expect(201);
      expect(eligBad.body.eligible).toBe(false);
      expect(eligBad.body.reasonCode).toBe("STUDENT_NOT_FOUND");

      const abena = await prisma.student.findUniqueOrThrow({
        where: { studentNumber: "CUG/23/0418" },
        include: { devices: { where: { status: "ACTIVE" }, include: { credential: true } } },
      });
      mockCredentialId = abena.devices[0].credential.credentialId;
      mockCounter = Number(abena.devices[0].credential.counter);

      const optsRes = await api(app)
        .post("/api/check-in/DEMO-CSC304-LIVE/webauthn/options")
        .send({ studentNumber: "CUG/23/0418" })
        .expect(201);
      expect(optsRes.body.challenge).toBeDefined();

      const tinyPngBase64 =
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
      const pendingSubmit = await api(app)
        .post("/api/check-in/DEMO-CSC304-LIVE/submit")
        .send({
          studentNumber: "CUG/23/0418",
          response: { id: mockCredentialId, rawId: mockCredentialId, type: "public-key", response: {} },
          location: { latitude: 7.355, longitude: -2.350, accuracyMeters: 12 },
          selfie: { dataBase64: tinyPngBase64, mimeType: "image/png" },
          requestManualVerification: true,
          manualVerificationNote: "GPS drift inside Lecture Hall B2",
        })
        .expect(201);
      expect(pendingSubmit.body.result).toBe("PENDING_REVIEW");
      expect(pendingSubmit.body.attemptId).toBeDefined();
      expect(pendingSubmit.body.studentAccessToken).toBeDefined();

      const ownHistory = await api(app)
        .get('/api/attendance/mine')
        .set(auth(pendingSubmit.body.studentAccessToken))
        .expect(200);
      expect(ownHistory.body.student.studentNumber).toBe('CUG/23/0418');
      expect(ownHistory.body.pendingAttempts.some((item: { id: string }) => item.id === pendingSubmit.body.attemptId)).toBe(true);
      await api(app)
        .post('/api/sessions')
        .set(auth(pendingSubmit.body.studentAccessToken))
        .send({ courseId, venueId, scheduledStart: new Date().toISOString(), scheduledEnd: new Date(Date.now() + 3600_000).toISOString() })
        .expect(403);

      const monRes = await api(app)
        .get("/api/sessions/" + valRes.body.session.id + "/monitoring")
        .set(auth(lecturerToken))
        .expect(200);
      const abenaRow = monRes.body.roster.find(
        (r) => r.studentNumber === "CUG/23/0418",
      );
      expect(abenaRow.displayStatus).toBe("PENDING_REVIEW");

      const selfieRes = await api(app)
        .get("/api/attendance/attempts/" + pendingSubmit.body.attemptId + "/selfie")
        .set(auth(lecturerToken))
        .expect(200);
      expect(selfieRes.headers["content-type"]).toContain("image/png");

      const approveRes = await api(app)
        .post("/api/attendance/attempts/" + pendingSubmit.body.attemptId + "/approve")
        .set(auth(lecturerToken))
        .send({ note: "Verified student in hall" })
        .expect(201);
      expect(approveRes.body.record.status).toMatch(/PRESENT|LATE/);
    });

    it("handles first-time QR device binding -> check-in -> returning check-in -> revoked rejection", async () => {
      const tinyPngBase64 =
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

      // 1. Revoked device student (CUG/25/0202) cannot bind silently or check in
      const revElig = await api(app)
        .post("/api/check-in/DEMO-CSC304-LIVE/eligibility")
        .send({ studentNumber: "CUG/25/0202" })
        .expect(201);
      expect(revElig.body.eligible).toBe(false);
      expect(revElig.body.reasonCode).toBe("DEVICE_REVOKED");

      await api(app)
        .post("/api/check-in/DEMO-CSC304-LIVE/webauthn/register/options")
        .send({ studentNumber: "CUG/25/0202" })
        .expect(403);

      // 2. First-time student (CUG/25/0101) gets requiresBinding: true + student fullName
      const firstElig = await api(app)
        .post("/api/check-in/DEMO-CSC304-LIVE/eligibility")
        .send({ studentNumber: "CUG/25/0101" })
        .expect(201);
      expect(firstElig.body.eligible).toBe(true);
      expect(firstElig.body.requiresBinding).toBe(true);
      expect(firstElig.body.deviceStatus).toBe("UNBOUND");
      expect(firstElig.body.student.fullName).toBe("Kwabena Boateng");

      // 3. First-time WebAuthn registration scoped to active QR token
      const regOpts = await api(app)
        .post("/api/check-in/DEMO-CSC304-LIVE/webauthn/register/options")
        .send({ studentNumber: "CUG/25/0101" })
        .expect(201);
      expect(regOpts.body.challenge).toBeTruthy();

      mockCredentialId = "cred-kwabena-first-time";
      const regVerify = await api(app)
        .post("/api/check-in/DEMO-CSC304-LIVE/webauthn/register/verify")
        .send({
          studentNumber: "CUG/25/0101",
          response: { id: mockCredentialId, rawId: mockCredentialId, type: "public-key", response: {} },
          platform: "Android",
          deviceLabel: "Kwabena Pixel",
        })
        .expect(201);
      expect(regVerify.body.status).toBe("ACTIVE");
      expect(regVerify.body.bindingProofToken).toBeTruthy();

      // 4. First-time check-in submit using bindingProofToken + valid GPS + selfie
      const firstSubmit = await api(app)
        .post("/api/check-in/DEMO-CSC304-LIVE/submit")
        .send({
          studentNumber: "CUG/25/0101",
          bindingProofToken: regVerify.body.bindingProofToken,
          location: { latitude: 7.3491, longitude: -2.3451, accuracyMeters: 10 },
          selfie: { dataBase64: tinyPngBase64, mimeType: "image/png" },
        })
        .expect(201);
      expect(["PRESENT", "LATE"]).toContain(firstSubmit.body.result);
      expect(firstSubmit.body.confirmationReference).toBeTruthy();
      expect(firstSubmit.body.checks.passkeyVerified).toBe(true);
      expect(firstSubmit.body.checks.selfieCaptured).toBe(true);

      // 5. Create a second open session for CSC 304 and verify returning student skips binding
      const csc304 = await prisma.course.findUniqueOrThrow({ where: { code: "CSC 304" } });
      const sess2 = await api(app)
        .post("/api/sessions")
        .set(auth(lecturerToken))
        .send({
          courseId: csc304.id,
          semester: "2026/2027-SEM1",
          venueId,
          scheduledStart: new Date(Date.now() - 60_000).toISOString(),
          scheduledEnd: new Date(Date.now() + 3600_000).toISOString(),
          requireLocation: false,
          requireSelfie: true,
          openImmediately: true,
        })
        .expect(201);
      const qr2 = await api(app)
        .post(`/api/sessions/${sess2.body.id}/qr`)
        .set(auth(lecturerToken))
        .expect(201);

      const retElig = await api(app)
        .post(`/api/check-in/${qr2.body.token}/eligibility`)
        .send({ studentNumber: "CUG/25/0101" })
        .expect(201);
      expect(retElig.body.eligible).toBe(true);
      expect(retElig.body.requiresBinding).toBe(false);
      expect(retElig.body.deviceStatus).toBe("ACTIVE");

      // Cannot re-register an already bound student
      await api(app)
        .post(`/api/check-in/${qr2.body.token}/webauthn/register/options`)
        .send({ studentNumber: "CUG/25/0101" })
        .expect(403);

      // Returning student authenticates via WebAuthn assertion
      mockCounter = 0;
      const authOpts = await api(app)
        .post(`/api/check-in/${qr2.body.token}/webauthn/options`)
        .send({ studentNumber: "CUG/25/0101" })
        .expect(201);
      expect(authOpts.body.allowCredentials.length).toBe(1);

      const retSubmit = await api(app)
        .post(`/api/check-in/${qr2.body.token}/submit`)
        .send({
          studentNumber: "CUG/25/0101",
          response: { id: mockCredentialId, rawId: mockCredentialId, type: "public-key", response: {} },
          selfie: { dataBase64: tinyPngBase64, mimeType: "image/png" },
        })
        .expect(201);
      expect(["PRESENT", "LATE"]).toContain(retSubmit.body.result);
      expect(retSubmit.body.checks.passkeyVerified).toBe(true);
    });
  });
});
