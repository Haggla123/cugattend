import { BadRequestException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as bcrypt from 'bcryptjs';
import * as XLSX from 'xlsx';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../common/decorators/current-user.decorator';
import { randomToken, sha256 } from '../common/utils/crypto';
import { MailService } from '../mail/mail.service';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class ImportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly mail: MailService,
    private readonly config: ConfigService,
  ) {}

  parseSpreadsheet(fileBuffer: Buffer): Array<Record<string, string>> {
    const workbook = XLSX.read(fileBuffer, { type: 'buffer' });
    const firstSheet = workbook.SheetNames[0];
    if (!firstSheet) {
      throw new BadRequestException('Spreadsheet contains no sheets');
    }
    const raw = XLSX.utils.sheet_to_json<Record<string, unknown>>(workbook.Sheets[firstSheet], {
      defval: '',
    });
    return raw.map((row) => {
      const normalized: Record<string, string> = {};
      for (const [k, v] of Object.entries(row)) {
        normalized[k.trim().toLowerCase().replace(/[^a-z0-9]/g, '')] = String(v ?? '').trim();
      }
      return normalized;
    });
  }

  private pick(row: Record<string, string>, keys: string[]): string {
    for (const k of keys) {
      if (row[k] != null && String(row[k]).trim() !== '') return String(row[k]).trim();
      const norm = k.toLowerCase().replace(/[^a-z0-9]/g, '');
      for (const [rk, rv] of Object.entries(row)) {
        if (rk.toLowerCase().replace(/[^a-z0-9]/g, '') === norm && String(rv ?? '').trim() !== '') {
          return String(rv).trim();
        }
      }
    }
    return '';
  }

  async importStudents(actorId: string, rows: Array<Record<string, string>>) {
    const role = await this.prisma.role.findUnique({ where: { name: 'STUDENT' } });
    if (!role) throw new BadRequestException('STUDENT role not seeded');
    const departments = await this.prisma.department.findMany();
    const deptByCode = new Map(departments.map((d) => [d.code.toUpperCase(), d.id]));
    const defaultCampus = await this.prisma.campus.findFirst();

    let created = 0;
    let updated = 0;
    const errors: Array<{ row: number; message: string }> = [];

    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      const studentNumber = this.pick(r, ['studentNumber', 'studentId', 'indexNumber', 'index']).toUpperCase();
      const firstName = this.pick(r, ['firstName', 'first_name']);
      const lastName = this.pick(r, ['lastName', 'last_name']);
      const fullName = this.pick(r, ['fullName', 'name']);
      const resolvedFirst = firstName || fullName.split(/\s+/)[0] || '';
      const resolvedLast = lastName || fullName.split(/\s+/).slice(1).join(' ') || 'Student';

      if (!studentNumber || !resolvedFirst) {
        errors.push({ row: i + 1, message: 'Missing studentNumber or name' });
        continue;
      }

      const email =
        this.pick(r, ['email']) ||
        `${studentNumber.toLowerCase().replace(/[^a-z0-9]/g, '.')}@cug.edu.gh`;
      const program = this.pick(r, ['program', 'programme']);
      const deptCode = this.pick(r, ['departmentCode', 'department']).toUpperCase();
      const yearRaw = Number(this.pick(r, ['yearLevel', 'level']));
      const yearLevel = Number.isFinite(yearRaw) && yearRaw >= 1 && yearRaw <= 6 ? yearRaw : 1;

      const existing = await this.prisma.student.findUnique({ where: { studentNumber } });
      if (existing) {
        await this.prisma.student.update({
          where: { id: existing.id },
          data: {
            firstName: resolvedFirst,
            lastName: resolvedLast,
            program: program || existing.program,
            departmentId: deptByCode.get(deptCode) ?? existing.departmentId,
            yearLevel,
          },
        });
        updated += 1;
      } else {
        const passwordHash = await bcrypt.hash('Student@2026', 10);
        await this.prisma.$transaction(async (tx) => {
          const user = await tx.user.upsert({
            where: { email: email.toLowerCase() },
            update: {},
            create: { email: email.toLowerCase(), passwordHash, roleId: role.id },
          });
          await tx.student.create({
            data: {
              userId: user.id,
              studentNumber,
              firstName: resolvedFirst,
              lastName: resolvedLast,
              program: program || undefined,
              departmentId: deptByCode.get(deptCode),
              campusId: defaultCampus?.id,
              yearLevel,
            },
          });
        });
        created += 1;
      }
    }

    await this.audit.record({
      actorId,
      action: 'import.students',
      entityType: 'Student',
      metadata: { total: rows.length, created, updated, errorCount: errors.length },
    });
    return { total: rows.length, created, updated, errors };
  }

  async importLecturers(actorId: string, rows: Array<Record<string, string>>) {
    void actorId;
    void rows;
    throw new BadRequestException('Use the staff import workflow so every lecturer receives an activation invitation.');
  }

  async importStaff(actor: AuthUser, rows: Array<Record<string, string>>) {
    const [roles, departments, courses, defaultCampus, setting] = await Promise.all([
      this.prisma.role.findMany({ where: { name: { not: 'STUDENT' } } }),
      this.prisma.department.findMany(),
      this.prisma.course.findMany(),
      this.prisma.campus.findFirst(),
      this.prisma.systemSetting.findUnique({ where: { id: 'default' } }),
    ]);

    const roleByName = new Map(roles.map((r) => [r.name.toUpperCase(), r]));
    const deptByCode = new Map(departments.map((d) => [d.code.toUpperCase(), d.id]));
    const courseByCode = new Map(courses.map((c) => [c.code.replace(/\s+/g, '').toUpperCase(), c]));
    const ttlHours =
      setting?.staffInvitationExpiryHours ??
      this.config.get<number>('staff.invitationExpiryHours') ??
      72;
    const isProduction = this.config.get<string>('env') === 'production';

    let created = 0;
    let updated = 0;
    const errors: Array<{ row: number; message: string }> = [];
    const invitations: Array<{
      email: string;
      staffNumber: string;
      fullName: string;
      role: string;
      emailDelivered: boolean;
      activationLink?: string;
    }> = [];

    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      const staffNumber = this.pick(r, ['staffId', 'staffNumber', 'id']).toUpperCase();
      const firstName = this.pick(r, ['firstName', 'first_name']);
      const lastName = this.pick(r, ['lastName', 'last_name']);
      const rawFullName = this.pick(r, ['fullName', 'name']);
      const fullName =
        rawFullName || `${firstName} ${lastName}`.trim();
      const email = this.pick(r, ['email', 'institutionalEmail']).toLowerCase();
      const roleName = (this.pick(r, ['role']) || 'LECTURER').toUpperCase();
      const title = this.pick(r, ['title']) || undefined;
      const deptCode = this.pick(r, ['departmentCode', 'department']).toUpperCase();
      const coursesRaw = this.pick(r, ['courses', 'courseCodes']);

      if (!staffNumber || !fullName || !email) {
        errors.push({
          row: i + 1,
          message: 'Missing required staffId, fullName, or email',
        });
        continue;
      }
      const allowedDomains = this.config.get<string[]>('staff.emailDomains') ?? ['cug.edu.gh'];
      if (!allowedDomains.includes(email.split('@').at(-1) ?? '')) {
        errors.push({ row: i + 1, message: `Email must use an approved institutional domain (${allowedDomains.join(', ')})` });
        continue;
      }

      const role = roleByName.get(roleName);
      if (!role) {
        errors.push({ row: i + 1, message: `Unknown staff role '${roleName}'` });
        continue;
      }

      // Enforce RBAC for role assignment during bulk import
      if (
        roleName === 'ADMIN' &&
        actor.roleName !== 'ADMIN' &&
        !actor.permissions.includes('roles.write')
      ) {
        errors.push({ row: i + 1, message: 'Forbidden: cannot assign ADMIN role' });
        continue;
      }
      if (
        (roleName === 'ICT_ADMIN' || roleName.includes('ADMIN')) &&
        actor.roleName !== 'ADMIN' &&
        !actor.permissions.includes('staff.admin.manage') &&
        !actor.permissions.includes('roles.write')
      ) {
        errors.push({
          row: i + 1,
          message: `Forbidden: requires staff.admin.manage to assign '${roleName}'`,
        });
        continue;
      }

      const courseIds: string[] = [];
      if (coursesRaw) {
        for (const codePart of coursesRaw.split(/[;,|]/)) {
          const cleaned = codePart.trim().replace(/\s+/g, '').toUpperCase();
          const course = courseByCode.get(cleaned);
          if (course) courseIds.push(course.id);
        }
      }

      const nameParts = fullName.replace(/\s+/g, ' ').split(' ');
      const resolvedFirst = firstName || nameParts[0];
      const resolvedLast = lastName || nameParts.slice(1).join(' ') || 'Staff';
      const departmentId = deptByCode.get(deptCode) ?? undefined;

      const existing = await this.prisma.user.findFirst({
        where: { OR: [{ email }, { staffNumber }] },
        include: { lecturer: true },
      });

      if (existing) {
        await this.prisma.$transaction(async (tx) => {
          await tx.user.update({
            where: { id: existing.id },
            data: {
              fullName,
              staffNumber,
              title: title ?? existing.title,
              departmentId: departmentId ?? existing.departmentId,
            },
          });
          if (existing.lecturer) {
            await tx.lecturer.update({
              where: { id: existing.lecturer.id },
              data: {
                firstName: resolvedFirst,
                lastName: resolvedLast,
                title: title ?? existing.lecturer.title,
                departmentId: departmentId ?? existing.lecturer.departmentId,
              },
            });
            if (courseIds.length > 0) {
              await tx.course.updateMany({
                where: { id: { in: courseIds } },
                data: { lecturerId: existing.lecturer.id },
              });
            }
          }
        });
        updated += 1;
      } else {
        const rawToken = randomToken(32);
        const tokenHash = sha256(rawToken);
        const expiresAt = new Date(Date.now() + ttlHours * 3600_000);

        const createdUser = await this.prisma.$transaction(async (tx) => {
          const user = await tx.user.create({
            data: {
              email,
              fullName,
              staffNumber,
              title: title ?? null,
              departmentId: departmentId ?? null,
              roleId: role.id,
              status: 'PENDING_ACTIVATION',
              passwordHash: null,
            },
          });

          if (roleName === 'LECTURER' || courseIds.length > 0) {
            const lecturer = await tx.lecturer.create({
              data: {
                userId: user.id,
                staffNumber,
                firstName: resolvedFirst,
                lastName: resolvedLast,
                title: title ?? null,
                departmentId: departmentId ?? null,
                campusId: defaultCampus?.id ?? null,
                status: 'ACTIVE',
              },
            });
            if (courseIds.length > 0) {
              await tx.course.updateMany({
                where: { id: { in: courseIds } },
                data: { lecturerId: lecturer.id },
              });
            }
          }

          await tx.staffInvitation.create({
            data: {
              userId: user.id,
              email,
              tokenHash,
              expiresAt,
              invitedById: actor.id,
              deliveryStatus: 'PENDING',
            },
          });

          return user;
        });

        const delivery = await this.mail.sendStaffInvitation({
          to: email,
          fullName,
          roleName,
          rawToken,
          expiresAt,
        });

        await this.prisma.staffInvitation.updateMany({
          where: { userId: createdUser.id, tokenHash },
          data: {
            deliveryStatus: delivery.delivered ? 'SENT' : 'NOT_SENT_EMAIL_UNCONFIGURED',
            deliveryNote: delivery.reason ?? null,
          },
        });

        invitations.push({
          email,
          staffNumber,
          fullName,
          role: roleName,
          emailDelivered: delivery.delivered,
          activationLink:
            !delivery.delivered && (!isProduction || !this.mail.getStatus().configured)
              ? this.mail.buildActivationUrl(rawToken)
              : undefined,
        });
        created += 1;
      }
    }

    await this.audit.record({
      actorId: actor.id,
      action: 'import.staff',
      entityType: 'User',
      metadata: { total: rows.length, created, updated, errorCount: errors.length },
    });

    return {
      total: rows.length,
      created,
      updated,
      errors,
      invitations,
      emailConfigured: this.mail.getStatus().configured,
    };
  }

  async importCourses(actorId: string, rows: Array<Record<string, string>>) {
    const departments = await this.prisma.department.findMany();
    const deptByCode = new Map(departments.map((d) => [d.code.toUpperCase(), d.id]));
    const lecturers = await this.prisma.lecturer.findMany();
    const lecByStaff = new Map(lecturers.map((l) => [l.staffNumber.toUpperCase(), l.id]));

    let created = 0;
    let updated = 0;
    const errors: Array<{ row: number; message: string }> = [];

    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      const code = this.pick(r, ['code', 'courseCode']).toUpperCase();
      const title = this.pick(r, ['title', 'courseTitle']);
      if (!code || !title) {
        errors.push({ row: i + 1, message: 'Missing course code or title' });
        continue;
      }
      const section = this.pick(r, ['section']) || 'Section A';
      const credits = Number(this.pick(r, ['credits'])) || 3;
      const semester = this.pick(r, ['semester']) || '2026/2027-SEM1';
      const deptCode = this.pick(r, ['departmentCode', 'department']).toUpperCase();
      const staffNumber = this.pick(r, ['staffNumber', 'lecturerStaffNumber']).toUpperCase();

      const existing = await this.prisma.course.findUnique({ where: { code } });
      if (existing) {
        await this.prisma.course.update({
          where: { id: existing.id },
          data: {
            title,
            section,
            credits,
            semester,
            departmentId: deptByCode.get(deptCode) ?? existing.departmentId,
            lecturerId: lecByStaff.get(staffNumber) ?? existing.lecturerId,
          },
        });
        updated += 1;
      } else {
        await this.prisma.course.create({
          data: {
            code,
            title,
            section,
            credits,
            semester,
            departmentId: deptByCode.get(deptCode),
            lecturerId: lecByStaff.get(staffNumber),
          },
        });
        created += 1;
      }
    }

    await this.audit.record({
      actorId,
      action: 'import.courses',
      entityType: 'Course',
      metadata: { total: rows.length, created, updated, errorCount: errors.length },
    });
    return { total: rows.length, created, updated, errors };
  }

  async importRegistrations(actorId: string, rows: Array<Record<string, string>>) {
    const setting = await this.prisma.systemSetting.findUnique({ where: { id: 'default' } });
    const defaultSemester = setting?.activeSemester ?? '2026/2027-SEM1';

    let created = 0;
    let updated = 0;
    const errors: Array<{ row: number; message: string }> = [];

    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      const studentNumber = this.pick(r, ['studentNumber', 'studentId', 'indexNumber']).toUpperCase();
      const courseCode = this.pick(r, ['courseCode', 'code']).toUpperCase();
      const semester = this.pick(r, ['semester']) || defaultSemester;
      const statusRaw = this.pick(r, ['status']).toUpperCase();
      const status =
        statusRaw === 'DROPPED' || statusRaw === 'COMPLETED' ? statusRaw : ('ENROLLED' as const);

      const [student, course] = await Promise.all([
        this.prisma.student.findUnique({ where: { studentNumber } }),
        this.prisma.course.findUnique({ where: { code: courseCode } }),
      ]);
      if (!student || !course) {
        errors.push({
          row: i + 1,
          message: `Unknown student (${studentNumber}) or course (${courseCode})`,
        });
        continue;
      }

      const existing = await this.prisma.courseRegistration.findUnique({
        where: {
          studentId_courseId_semester: {
            studentId: student.id,
            courseId: course.id,
            semester,
          },
        },
      });
      await this.prisma.courseRegistration.upsert({
        where: {
          studentId_courseId_semester: {
            studentId: student.id,
            courseId: course.id,
            semester,
          },
        },
        update: { status },
        create: { studentId: student.id, courseId: course.id, semester, status },
      });
      if (existing) updated += 1;
      else created += 1;
    }

    await this.audit.record({
      actorId,
      action: 'import.registrations',
      entityType: 'CourseRegistration',
      metadata: { total: rows.length, created, updated, errorCount: errors.length },
    });
    return { total: rows.length, created, updated, errors };
  }
}
