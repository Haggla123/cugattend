import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  AuthenticationResponseJSON,
  generateAuthenticationOptions,
  generateRegistrationOptions,
  RegistrationResponseJSON,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from '@simplewebauthn/server';
import type { WebAuthnCredential } from '@simplewebauthn/server';
import { AuthUser } from '../common/decorators/current-user.decorator';
import { randomToken, sha256 } from '../common/utils/crypto';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { DevicesService } from '../devices/devices.service';

interface PendingRegistration {
  challenge: string;
  authorizationId?: string;
  sessionId?: string;
  studentId: string;
  userId: string;
  firstName: string;
}

export interface CheckInBindingProof {
  sessionId: string;
  studentId: string;
  userId: string;
  credentialRowId: string;
  deviceId: string;
}

interface PendingAuthentication {
  challenge: string;
  userId: string;
}

@Injectable()
export class WebauthnService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly config: ConfigService,
    private readonly devices: DevicesService,
  ) {}

  private get rpID() {
    return this.config.get<string>('webauthn.rpID')!;
  }
  private get rpName() {
    return this.config.get<string>('webauthn.rpName')!;
  }
  private get origins() {
    return this.config.get<string[]>('webauthn.origins')!;
  }
  private get challengeTtl() {
    return this.config.get<number>('webauthn.challengeTtlSeconds') ?? 120;
  }

  // ------------------------------------------------------------------
  // Registration (device binding)
  // ------------------------------------------------------------------

  async registrationOptions(user: AuthUser, authorizationCode: string) {
    const student = await this.prisma.student.findUnique({ where: { userId: user.id } });
    if (!student) throw new ForbiddenException('No student profile on this account');
    return this.registrationOptionsForStudent(student.id, authorizationCode);
  }

  async registrationOptionsByCode(studentNumber: string, authorizationCode: string) {
    const student = await this.prisma.student.findFirst({
      where: { studentNumber: { equals: studentNumber.trim(), mode: 'insensitive' } },
    });
    if (!student) throw new UnauthorizedException('Student index number not found');
    return this.registrationOptionsForStudent(student.id, authorizationCode);
  }

  private async registrationOptionsForStudent(studentId: string, authorizationCode: string) {
    const student = await this.prisma.student.findUnique({
      where: { id: studentId },
      include: { user: { select: { id: true, email: true } } },
    });
    if (!student || !student.user) throw new ForbiddenException('No student profile found');
    if (student.status !== 'ACTIVE') throw new ForbiddenException('Student profile is not active');

    const authz = await this.prisma.deviceAuthorization.findFirst({
      where: {
        studentId: student.id,
        codeHash: sha256(authorizationCode.trim().toUpperCase()),
        usedAt: null,
        expiresAt: { gt: new Date() },
      },
      orderBy: { createdAt: 'desc' },
    });
    if (!authz) {
      throw new UnauthorizedException('Invalid or expired device authorisation code');
    }

    const existing = await this.prisma.webAuthnCredential.findMany({
      where: { userId: student.userId, status: 'ACTIVE' },
      select: { credentialId: true, transports: true },
    });

    const options = await generateRegistrationOptions({
      rpName: this.rpName,
      rpID: this.rpID,
      userName: student.user.email,
      userDisplayName: `${student.firstName} ${student.lastName}`,
      userID: new TextEncoder().encode(student.userId),
      attestationType: 'none',
      excludeCredentials: existing.map((c) => ({
        id: c.credentialId,
        transports: c.transports as never,
      })),
      authenticatorSelection: {
        residentKey: 'preferred',
        userVerification: 'required',
      },
    });

    const pending: PendingRegistration = {
      challenge: options.challenge,
      authorizationId: authz.id,
      studentId: student.id,
      userId: student.userId,
      firstName: student.firstName,
    };
    await this.redis.setJson(`webauthn:reg:${student.userId}`, pending, this.challengeTtl);
    return options;
  }

  async verifyRegistration(
    user: AuthUser,
    response: RegistrationResponseJSON,
    meta: { platform?: string; deviceLabel?: string; userAgent?: string },
  ) {
    return this.verifyRegistrationForUserId(user.id, response, meta);
  }

  async verifyRegistrationByCode(
    studentNumber: string,
    response: RegistrationResponseJSON,
    meta: { platform?: string; deviceLabel?: string; userAgent?: string },
  ) {
    const student = await this.prisma.student.findFirst({
      where: { studentNumber: { equals: studentNumber.trim(), mode: 'insensitive' } },
    });
    if (!student) throw new UnauthorizedException('Student index number not found');
    return this.verifyRegistrationForUserId(student.userId, response, meta);
  }

  private async verifyAndExtractRegistration(
    expectedChallenge: string,
    response: RegistrationResponseJSON,
    firstName: string,
    deviceLabel?: string,
  ) {
    let verification;
    try {
      verification = await verifyRegistrationResponse({
        response,
        expectedChallenge,
        expectedOrigin: this.origins,
        expectedRPID: this.rpID,
        requireUserVerification: true,
      });
    } catch (err) {
      throw new BadRequestException(
        `Registration verification failed: ${(err as Error).message}`,
      );
    }
    if (!verification.verified || !verification.registrationInfo) {
      throw new BadRequestException('Registration verification failed');
    }

    const { credential, credentialBackedUp, credentialDeviceType } = verification.registrationInfo;
    const backupState = credentialBackedUp
      ? 'Synced passkey (Backed up)'
      : credentialDeviceType === 'multiDevice'
        ? 'Multi-device passkey'
        : 'Single-device (Not backed up)';

    return {
      credentialId: credential.id,
      publicKey: Buffer.from(credential.publicKey).toString('base64url'),
      counter: BigInt(credential.counter ?? 0),
      transports: (response.response.transports ?? []) as string[],
      backupState,
      label: deviceLabel?.trim() || `Primary Smartphone (${firstName})`,
    };
  }

  private async verifyRegistrationForUserId(
    userId: string,
    response: RegistrationResponseJSON,
    meta: { platform?: string; deviceLabel?: string; userAgent?: string },
  ) {
    const pending = await this.redis.consume<PendingRegistration>(`webauthn:reg:${userId}`);
    if (!pending || pending.userId !== userId || !pending.authorizationId) {
      throw new BadRequestException('No pending registration challenge (expired or already used)');
    }

    const extracted = await this.verifyAndExtractRegistration(
      pending.challenge,
      response,
      pending.firstName,
      meta.deviceLabel,
    );

    const result = await this.prisma.$transaction(async (tx) => {
      await tx.deviceAuthorization.update({
        where: { id: pending.authorizationId! },
        data: { usedAt: new Date() },
      });

      const credentialRow = await tx.webAuthnCredential.create({
        data: {
          userId,
          credentialId: extracted.credentialId,
          publicKey: extracted.publicKey,
          counter: extracted.counter,
          transports: extracted.transports,
          status: 'ACTIVE',
        },
      });

      const device = await tx.studentDevice.create({
        data: {
          studentId: pending.studentId,
          userId,
          credentialId: credentialRow.id,
          status: 'PENDING',
          deviceLabel: extracted.label,
          platform: meta.platform,
          userAgent: meta.userAgent,
          backupState: extracted.backupState,
        },
      });

      const replacement = await this.devices.completePendingReplacement(
        tx,
        pending.studentId,
        device.id,
      );
      if (!replacement) {
        // Ensure one active primary device per student on initial registration too.
        await tx.studentDevice.updateMany({
          where: { studentId: pending.studentId, status: 'ACTIVE', id: { not: device.id } },
          data: { status: 'REPLACED', revokedAt: new Date(), revokeReason: 'superseded' },
        });
        await tx.studentDevice.update({
          where: { id: device.id },
          data: { status: 'ACTIVE', boundAt: new Date(), activatedAt: new Date() },
        });
      }

      return { credentialRow, device, replacement };
    });

    await this.devices.recordAudit('webauthn.register', userId, result.credentialRow.id, {
      deviceId: result.device.id,
      studentId: pending.studentId,
      backupState: extracted.backupState,
    });
    return {
      credentialId: extracted.credentialId,
      deviceId: result.device.id,
      deviceLabel: extracted.label,
      backupState: extracted.backupState,
      status: 'ACTIVE',
      replacementCompleted: result.replacement,
    };
  }

  // ------------------------------------------------------------------
  // First-time QR check-in device binding (only when student has 0 devices)
  // ------------------------------------------------------------------

  async registrationOptionsFirstTime(studentId: string, sessionId: string) {
    const student = await this.prisma.student.findUnique({
      where: { id: studentId },
      include: {
        user: {
          select: {
            id: true,
            email: true,
            status: true,
            credentials: { select: { id: true } },
          },
        },
        devices: { select: { id: true } },
        replacementRequests: {
          where: { status: { in: ['PENDING', 'APPROVED'] } },
          select: { id: true },
        },
      },
    });
    if (!student || !student.user) throw new ForbiddenException('No student profile found');
    if (student.status !== 'ACTIVE' || student.user.status !== 'ACTIVE') {
      throw new ForbiddenException('Student profile is not active');
    }
    if (
      student.devices.length > 0 ||
      student.user.credentials.length > 0 ||
      student.replacementRequests.length > 0
    ) {
      throw new ForbiddenException(
        'A device or credential is already associated with this student account. Use ICT device recovery instead.',
      );
    }

    const options = await generateRegistrationOptions({
      rpName: this.rpName,
      rpID: this.rpID,
      userName: student.user.email,
      userDisplayName: `${student.firstName} ${student.lastName}`,
      userID: new TextEncoder().encode(student.userId),
      attestationType: 'none',
      excludeCredentials: [],
      authenticatorSelection: {
        residentKey: 'preferred',
        userVerification: 'required',
      },
    });

    const pending: PendingRegistration = {
      challenge: options.challenge,
      sessionId,
      studentId: student.id,
      userId: student.userId,
      firstName: student.firstName,
    };
    await this.redis.setJson(
      `webauthn:checkin-reg:${sessionId}:${student.userId}`,
      pending,
      this.challengeTtl,
    );
    return options;
  }

  async verifyRegistrationFirstTime(params: {
    studentId: string;
    sessionId: string;
    response: RegistrationResponseJSON;
    platform?: string;
    deviceLabel?: string;
    userAgent?: string;
  }) {
    const student = await this.prisma.student.findUnique({
      where: { id: params.studentId },
      include: { user: { select: { id: true, status: true } } },
    });
    if (!student || !student.user) throw new ForbiddenException('No student profile found');

    const pending = await this.redis.consume<PendingRegistration>(
      `webauthn:checkin-reg:${params.sessionId}:${student.userId}`,
    );
    if (!pending || pending.studentId !== student.id || pending.sessionId !== params.sessionId) {
      throw new BadRequestException('No pending device binding challenge (expired or already used)');
    }

    const extracted = await this.verifyAndExtractRegistration(
      pending.challenge,
      params.response,
      pending.firstName,
      params.deviceLabel,
    );

    const now = new Date();
    const result = await this.prisma.$transaction(async (tx) => {
      const [existingDevices, existingCreds] = await Promise.all([
        tx.studentDevice.count({ where: { studentId: student.id } }),
        tx.webAuthnCredential.count({ where: { userId: student.userId } }),
      ]);
      if (existingDevices > 0 || existingCreds > 0) {
        throw new ForbiddenException(
          'A device credential is already registered for this student. Contact ICT Directorate.',
        );
      }

      const credentialRow = await tx.webAuthnCredential.create({
        data: {
          userId: student.userId,
          credentialId: extracted.credentialId,
          publicKey: extracted.publicKey,
          counter: extracted.counter,
          transports: extracted.transports,
          status: 'ACTIVE',
          lastUsedAt: now,
        },
      });

      const device = await tx.studentDevice.create({
        data: {
          studentId: student.id,
          userId: student.userId,
          credentialId: credentialRow.id,
          status: 'ACTIVE',
          deviceLabel: extracted.label,
          platform: params.platform,
          userAgent: params.userAgent,
          backupState: extracted.backupState,
          boundAt: now,
          activatedAt: now,
        },
      });

      return { credentialRow, device };
    });

    await this.devices.recordAudit('webauthn.register', student.userId, result.credentialRow.id, {
      deviceId: result.device.id,
      studentId: student.id,
      sessionId: params.sessionId,
      firstTimeCheckIn: true,
      backupState: extracted.backupState,
    });

    const bindingProofToken = randomToken(24);
    const proof: CheckInBindingProof = {
      sessionId: params.sessionId,
      studentId: student.id,
      userId: student.userId,
      credentialRowId: result.credentialRow.id,
      deviceId: result.device.id,
    };
    await this.redis.setJson(`webauthn:bind-proof:${bindingProofToken}`, proof, 600);

    return {
      credentialId: extracted.credentialId,
      deviceId: result.device.id,
      deviceLabel: extracted.label,
      platform: params.platform ?? 'Smartphone',
      backupState: extracted.backupState,
      status: 'ACTIVE',
      bindingProofToken,
    };
  }

  async consumeCheckInBindingProof(proofToken: string): Promise<CheckInBindingProof | null> {
    return this.redis.consume<CheckInBindingProof>(`webauthn:bind-proof:${proofToken}`);
  }

  // ------------------------------------------------------------------
  // Authentication (assertion) — used by the check-in flow
  // ------------------------------------------------------------------

  async authenticationOptions(user: AuthUser, credentialId?: string) {
    return this.authenticationOptionsForUserId(user.id, credentialId);
  }

  async authenticationOptionsForUserId(userId: string, credentialId?: string) {
    const credentials = await this.prisma.webAuthnCredential.findMany({
      where: {
        userId,
        status: 'ACTIVE',
        ...(credentialId ? { credentialId } : {}),
      },
      include: { device: true },
    });
    const usable = credentials.filter((c) => c.device?.status === 'ACTIVE');
    if (usable.length === 0) {
      throw new ForbiddenException('No active registered device for this account');
    }

    const options = await generateAuthenticationOptions({
      rpID: this.rpID,
      allowCredentials: usable.map((c) => ({
        id: c.credentialId,
        transports: c.transports as never,
      })),
      userVerification: 'required',
    });

    const pending: PendingAuthentication = { challenge: options.challenge, userId };
    await this.redis.setJson(`webauthn:auth:${userId}`, pending, this.challengeTtl);
    return options;
  }

  async verifyAuthentication(
    user: AuthUser,
    response: AuthenticationResponseJSON,
  ): Promise<{ credentialId: string; credentialRowId: string; deviceId: string }> {
    return this.verifyAuthenticationForUserId(user.id, response);
  }

  async verifyAuthenticationForUserId(
    userId: string,
    response: AuthenticationResponseJSON,
  ): Promise<{ credentialId: string; credentialRowId: string; deviceId: string }> {
    const pending = await this.redis.consume<PendingAuthentication>(`webauthn:auth:${userId}`);
    if (!pending || pending.userId !== userId) {
      throw new UnauthorizedException('No pending authentication challenge (expired or already used)');
    }

    const credential = await this.prisma.webAuthnCredential.findUnique({
      where: { credentialId: response.id },
      include: { device: true },
    });
    if (!credential || credential.userId !== userId) {
      throw new UnauthorizedException('Unknown credential');
    }
    if (credential.status !== 'ACTIVE') {
      throw new ForbiddenException('Credential has been revoked');
    }
    if (!credential.device || credential.device.status !== 'ACTIVE') {
      throw new ForbiddenException('Device is not active');
    }

    const waCredential: WebAuthnCredential = {
      id: credential.credentialId,
      publicKey: Buffer.from(credential.publicKey, 'base64url'),
      counter: Number(credential.counter),
      transports: credential.transports as never,
    };

    let verification;
    try {
      verification = await verifyAuthenticationResponse({
        response,
        expectedChallenge: pending.challenge,
        expectedOrigin: this.origins,
        expectedRPID: this.rpID,
        credential: waCredential,
        requireUserVerification: true,
      });
    } catch (err) {
      throw new UnauthorizedException(
        `Assertion verification failed: ${(err as Error).message}`,
      );
    }
    if (!verification.verified) {
      throw new UnauthorizedException('Assertion verification failed');
    }

    const { newCounter } = verification.authenticationInfo;
    if (newCounter > 0 && BigInt(newCounter) <= credential.counter) {
      throw new UnauthorizedException('Authenticator counter did not advance');
    }

    await this.prisma.webAuthnCredential.update({
      where: { id: credential.id },
      data: { counter: BigInt(newCounter), lastUsedAt: new Date() },
    });

    return {
      credentialId: credential.credentialId,
      credentialRowId: credential.id,
      deviceId: credential.device.id,
    };
  }
}
