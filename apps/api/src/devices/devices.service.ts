import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma, ReplacementType } from '@prisma/client';
import { generateAuthCode, sha256 } from '../common/utils/crypto';
import { AuditService } from '../audit/audit.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';

type Tx = Prisma.TransactionClient;

@Injectable()
export class DevicesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  async createAuthorization(studentId: string, actorId: string) {
    const student = await this.prisma.student.findUnique({ where: { id: studentId } });
    if (!student) throw new NotFoundException('Student not found');
    if (student.status !== 'ACTIVE') {
      throw new BadRequestException('Cannot bind a device for an inactive student');
    }

    const ttl = this.config.get<number>('devices.authCodeTtlSeconds') ?? 600;
    const length = this.config.get<number>('devices.authCodeLength') ?? 8;
    const code = generateAuthCode(length);

    const authz = await this.prisma.deviceAuthorization.create({
      data: {
        studentId,
        codeHash: sha256(code),
        expiresAt: new Date(Date.now() + ttl * 1000),
        createdById: actorId,
      },
    });

    await this.audit.record({
      actorId,
      action: 'device.authorization_created',
      entityType: 'DeviceAuthorization',
      entityId: authz.id,
      metadata: { studentId, expiresAt: authz.expiresAt },
    });

    return {
      authorizationId: authz.id,
      code,
      expiresAt: authz.expiresAt,
      studentNumber: student.studentNumber,
      registrationPath: `/student/device/register?code=${encodeURIComponent(code)}&student=${encodeURIComponent(student.studentNumber)}`,
    };
  }

  async listAuthorizations(studentId?: string) {
    return this.prisma.deviceAuthorization.findMany({
      where: {
        ...(studentId ? { studentId } : {}),
        usedAt: null,
        expiresAt: { gt: new Date() },
      },
      include: {
        student: { select: { id: true, studentNumber: true, firstName: true, lastName: true } },
        createdBy: { select: { email: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  async listDevices(query: { studentId?: string; status?: string; take?: number }) {
    return this.prisma.studentDevice.findMany({
      where: {
        ...(query.studentId ? { studentId: query.studentId } : {}),
        ...(query.status ? { status: query.status as never } : {}),
      },
      include: {
        student: { select: { id: true, studentNumber: true, firstName: true, lastName: true, program: true, yearLevel: true } },
        credential: { select: { credentialId: true, status: true, createdAt: true, lastUsedAt: true } },
        revokedBy: { select: { email: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: Math.min(query.take ?? 100, 500),
    });
  }

  async myDevices(studentId: string) {
    return this.prisma.studentDevice.findMany({
      where: { studentId },
      include: {
        credential: { select: { credentialId: true, status: true, createdAt: true, lastUsedAt: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async requestReplacement(params: {
    studentId: string;
    type: ReplacementType;
    reason: string;
    oldDeviceId?: string;
    channel: 'ONLINE' | 'IN_PERSON';
    requestedById?: string;
  }) {
    const student = await this.prisma.student.findUnique({ where: { id: params.studentId } });
    if (!student) throw new NotFoundException('Student not found');

    const activeDevice = await this.prisma.studentDevice.findFirst({
      where: { studentId: params.studentId, status: 'ACTIVE' },
    });
    if (!activeDevice && params.type === 'NORMAL') {
      throw new BadRequestException('No active device to replace; request an initial binding instead');
    }
    const oldDeviceId = params.oldDeviceId ?? activeDevice?.id ?? null;

    const pending = await this.prisma.deviceReplacementRequest.findFirst({
      where: { studentId: params.studentId, status: { in: ['PENDING', 'APPROVED'] } },
    });
    if (pending) {
      throw new BadRequestException('A replacement request is already in progress');
    }

    const request = await this.prisma.deviceReplacementRequest.create({
      data: {
        studentId: params.studentId,
        type: params.type,
        reason: params.reason,
        channel: params.channel,
        oldDeviceId,
        requestedById: params.requestedById ?? null,
      },
    });

    await this.audit.record({
      actorId: params.requestedById ?? null,
      action: 'device.replacement_requested',
      entityType: 'DeviceReplacementRequest',
      entityId: request.id,
      metadata: { studentId: params.studentId, type: params.type, channel: params.channel },
    });
    return request;
  }

  async listReplacementRequests(query: { status?: string; studentId?: string; mineStudentId?: string }) {
    return this.prisma.deviceReplacementRequest.findMany({
      where: {
        ...(query.status ? { status: query.status as never } : {}),
        ...(query.studentId ? { studentId: query.studentId } : {}),
        ...(query.mineStudentId ? { studentId: query.mineStudentId } : {}),
      },
      include: {
        student: { select: { id: true, studentNumber: true, firstName: true, lastName: true } },
        oldDevice: {
          select: {
            id: true,
            status: true,
            platform: true,
            deviceLabel: true,
            backupState: true,
            activatedAt: true,
            credential: { select: { lastUsedAt: true } },
          },
        },
        reviewedBy: { select: { email: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
  }

  async approveReplacement(id: string, reviewerId: string, note?: string) {
    const request = await this.prisma.deviceReplacementRequest.findUnique({ where: { id } });
    if (!request) throw new NotFoundException('Replacement request not found');
    if (request.status !== 'PENDING') {
      throw new BadRequestException(`Request is ${request.status}, not PENDING`);
    }

    const setting = await this.prisma.systemSetting.findUnique({ where: { id: 'default' } });
    const limit = setting?.semesterReplacementLimit ?? 2;
    const completedCount = await this.prisma.deviceReplacementRequest.count({
      where: { studentId: request.studentId, status: { in: ['APPROVED', 'COMPLETED'] } },
    });
    if (completedCount >= limit && request.type === 'NORMAL') {
      throw new BadRequestException(
        `Student has reached the configurable semester replacement limit (${limit}).`,
      );
    }

    const authz = await this.createAuthorization(request.studentId, reviewerId);

    await this.prisma.deviceReplacementRequest.update({
      where: { id },
      data: {
        status: 'APPROVED',
        reviewedById: reviewerId,
        reviewedAt: new Date(),
        reviewNote: note,
      },
    });

    if (request.type === 'LOST_COMPROMISED' && request.oldDeviceId) {
      await this.prisma.$transaction(async (tx) => {
        await this.revokeDevice(tx, request.oldDeviceId!, reviewerId, 'lost_or_compromised');
      });
    }

    const student = await this.prisma.student.findUnique({
      where: { id: request.studentId },
      include: { user: { select: { id: true } } },
    });
    if (student?.user) {
      await this.notifications.notify({
        userId: student.user.id,
        type: 'SUCCESS',
        title: 'Device replacement approved',
        body: `Authorisation code: ${authz.code} (expires ${authz.expiresAt.toISOString()})`,
        data: {
          replacementRequestId: id,
          authorizationId: authz.authorizationId,
          code: authz.code,
          registrationPath: authz.registrationPath,
        },
      });
    }

    await this.audit.record({
      actorId: reviewerId,
      action: 'device.replacement_approved',
      entityType: 'DeviceReplacementRequest',
      entityId: id,
      metadata: { studentId: request.studentId, type: request.type, authorizationId: authz.authorizationId },
    });

    return { request: { ...request, status: 'APPROVED' }, authorization: authz };
  }

  async rejectReplacement(id: string, reviewerId: string, note?: string) {
    const request = await this.prisma.deviceReplacementRequest.findUnique({ where: { id } });
    if (!request) throw new NotFoundException('Replacement request not found');
    if (request.status !== 'PENDING') {
      throw new BadRequestException(`Request is ${request.status}, not PENDING`);
    }
    const updated = await this.prisma.deviceReplacementRequest.update({
      where: { id },
      data: {
        status: 'REJECTED',
        reviewedById: reviewerId,
        reviewedAt: new Date(),
        reviewNote: note,
      },
    });
    await this.audit.record({
      actorId: reviewerId,
      action: 'device.replacement_rejected',
      entityType: 'DeviceReplacementRequest',
      entityId: id,
      metadata: { studentId: request.studentId, note },
    });
    return updated;
  }

  async cancelReplacement(id: string, studentId: string, actorId: string) {
    const request = await this.prisma.deviceReplacementRequest.findUnique({ where: { id } });
    if (!request) throw new NotFoundException('Replacement request not found');
    if (request.studentId !== studentId) {
      throw new ForbiddenException('You can only cancel your own replacement request');
    }
    if (request.status !== 'PENDING') {
      throw new BadRequestException(`Cannot cancel a request in status ${request.status}`);
    }
    const updated = await this.prisma.deviceReplacementRequest.update({
      where: { id },
      data: { status: 'CANCELLED', reviewNote: 'Cancelled by student' },
    });
    await this.audit.record({
      actorId,
      action: 'device.replacement_cancelled',
      entityType: 'DeviceReplacementRequest',
      entityId: id,
      metadata: { studentId },
    });
    return updated;
  }

  async emergencyRevoke(deviceId: string, actorId: string, reason: string) {
    const device = await this.prisma.studentDevice.findUnique({ where: { id: deviceId } });
    if (!device) throw new NotFoundException('Device not found');
    if (device.status === 'REVOKED') throw new BadRequestException('Device already revoked');

    const updated = await this.prisma.$transaction(async (tx) => {
      return this.revokeDevice(tx, deviceId, actorId, reason, true);
    });

    const student = await this.prisma.student.findUnique({
      where: { id: device.studentId },
      include: { user: { select: { id: true } } },
    });
    if (student?.user) {
      await this.notifications.notify({
        userId: student.user.id,
        type: 'ALERT',
        title: 'Device revoked',
        body: `Your registered device was revoked: ${reason}`,
      });
    }
    return updated;
  }

  async revokeDevice(
    tx: Tx,
    deviceId: string,
    actorId: string | null,
    reason: string,
    emergency = false,
  ) {
    const device = await tx.studentDevice.findUnique({ where: { id: deviceId } });
    if (!device) throw new NotFoundException('Device not found');
    const now = new Date();
    const updated = await tx.studentDevice.update({
      where: { id: deviceId },
      data: {
        status: 'REVOKED',
        revokedAt: now,
        revokedById: actorId,
        revokeReason: reason,
      },
    });
    await tx.webAuthnCredential.update({
      where: { id: device.credentialId },
      data: { status: 'REVOKED', revokedAt: now },
    });
    await this.audit.record({
      actorId,
      action: emergency ? 'device.emergency_revoked' : 'device.revoked',
      entityType: 'StudentDevice',
      entityId: deviceId,
      metadata: { studentId: device.studentId, credentialId: device.credentialId, reason },
    });
    return updated;
  }

  async completePendingReplacement(
    tx: Tx,
    studentId: string,
    newDeviceId: string,
  ): Promise<boolean> {
    const request = await tx.deviceReplacementRequest.findFirst({
      where: { studentId, status: 'APPROVED' },
      orderBy: { reviewedAt: 'desc' },
    });
    if (!request) return false;

    await tx.studentDevice.update({
      where: { id: newDeviceId },
      data: { status: 'ACTIVE', boundAt: new Date(), activatedAt: new Date() },
    });

    if (request.oldDeviceId && request.oldDeviceId !== newDeviceId) {
      const old = await tx.studentDevice.findUnique({ where: { id: request.oldDeviceId } });
      if (old && old.status === 'ACTIVE') {
        await tx.studentDevice.update({
          where: { id: old.id },
          data: { status: 'REPLACED', revokedAt: new Date(), revokeReason: 'replaced' },
        });
        await tx.webAuthnCredential.update({
          where: { id: old.credentialId },
          data: { status: 'REVOKED', revokedAt: new Date() },
        });
      }
    }

    await tx.studentDevice.updateMany({
      where: { studentId, status: 'ACTIVE', id: { not: newDeviceId } },
      data: { status: 'REPLACED', revokedAt: new Date(), revokeReason: 'superseded' },
    });
    await tx.webAuthnCredential.updateMany({
      where: {
        userId: (await tx.student.findUniqueOrThrow({ where: { id: studentId } })).userId,
        status: 'ACTIVE',
        device: { status: { not: 'ACTIVE' } },
      },
      data: { status: 'REVOKED', revokedAt: new Date() },
    });

    await tx.deviceReplacementRequest.update({
      where: { id: request.id },
      data: { status: 'COMPLETED', completedAt: new Date() },
    });
    await this.audit.record({
      actorId: null,
      action: 'device.replacement_completed',
      entityType: 'DeviceReplacementRequest',
      entityId: request.id,
      metadata: { studentId, newDeviceId, oldDeviceId: request.oldDeviceId },
    });
    return true;
  }

  async activateDevice(deviceId: string) {
    return this.prisma.studentDevice.update({
      where: { id: deviceId },
      data: { status: 'ACTIVE', boundAt: new Date(), activatedAt: new Date() },
    });
  }

  recordAudit(action: string, actorId: string | null, entityId: string, metadata?: Prisma.InputJsonValue) {
    return this.audit.record({
      actorId,
      action,
      entityType: 'WebAuthnCredential',
      entityId,
      metadata,
    });
  }
}
