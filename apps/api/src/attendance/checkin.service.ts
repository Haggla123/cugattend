import {
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { AuthenticationResponseJSON, RegistrationResponseJSON } from '@simplewebauthn/server';
import { AttemptFailureReason, CheckInResult, Prisma } from '@prisma/client';
import { AuthUser } from '../common/decorators/current-user.decorator';
import { PrismaService } from '../prisma/prisma.service';
import { WebauthnService } from '../webauthn/webauthn.service';
import { LocationService } from '../location/location.service';
import { StorageService } from '../storage/storage.service';
import { NotificationsService } from '../notifications/notifications.service';
import { RealtimeService } from '../realtime/realtime.service';
import { AuditService } from '../audit/audit.service';
import { SessionsService } from './sessions.service';
import {
  CheckInDto,
  QrFirstTimeRegisterVerifyDto,
  QrSubmitCheckInDto,
} from './dto/attendance.dto';

export interface CheckInOutcome {
  result: 'PRESENT' | 'LATE' | 'PENDING_REVIEW' | 'FAILED';
  failureReason?: AttemptFailureReason;
  message: string;
  sessionId?: string;
  recordId?: string;
  attemptId?: string;
  confirmationReference?: string;
  checkedInAt?: string;
  distanceMeters?: number | null;
  requiredRadiusMeters?: number;
  locationDetails?: {
    status: 'VERIFIED' | 'REJECTED';
    reason?: string;
    message: string;
    distanceMeters: number | null;
    accuracyMeters: number | null;
    radiusMeters: number;
    simulated: boolean;
  };
  studentAccessToken?: string;
  checks?: {
    passkeyVerified: boolean;
    locationVerified: boolean;
    selfieCaptured: boolean;
    locationSimulated?: boolean;
  };
}

@Injectable()
export class CheckinService {
  constructor(
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
    private readonly sessions: SessionsService,
    private readonly webauthn: WebauthnService,
    private readonly location: LocationService,
    private readonly storage: StorageService,
    private readonly notifications: NotificationsService,
    private readonly realtime: RealtimeService,
    private readonly audit: AuditService,
    private readonly jwt: JwtService,
  ) {}

  async studentHistoryAccessOptions(studentNumber: string) {
    const student = await this.findActiveStudentForHistory(studentNumber);
    try {
      return await this.webauthn.authenticationOptionsForUserId(student.userId);
    } catch {
      throw new UnauthorizedException(
        'No active registered phone was found for this student ID. Complete a QR check-in or contact ICT.',
      );
    }
  }

  async verifyStudentHistoryAccess(
    studentNumber: string,
    response: Record<string, unknown>,
    ipAddress?: string,
  ) {
    const student = await this.findActiveStudentForHistory(studentNumber);
    try {
      await this.webauthn.verifyAuthenticationForUserId(
        student.userId,
        response as unknown as AuthenticationResponseJSON,
      );
    } catch {
      throw new UnauthorizedException(
        'This phone could not authenticate. Use the student’s registered device or contact ICT for recovery.',
      );
    }

    const accessToken = await this.jwt.signAsync({
      sub: student.user.id,
      tv: student.user.tokenVersion,
      scope: 'student-history',
    });
    await this.audit.record({
      actorId: student.user.id,
      action: 'student.history_access',
      entityType: 'Student',
      entityId: student.id,
      ipAddress,
      metadata: { method: 'WEBAUTHN' },
    });
    return { accessToken };
  }

  private async findActiveStudentForHistory(studentNumber: string) {
    const student = await this.prisma.student.findFirst({
      where: { studentNumber: { equals: studentNumber.trim(), mode: 'insensitive' } },
      include: { user: { select: { id: true, status: true, tokenVersion: true, role: { select: { name: true } } } } },
    });
    if (
      !student ||
      student.status !== 'ACTIVE' ||
      student.user.status !== 'ACTIVE' ||
      student.user.role.name !== 'STUDENT'
    ) {
      throw new UnauthorizedException('Student record or registered phone could not be verified.');
    }
    return student;
  }

  /**
   * Public QR token validation (no personal data returned).
   */
  async validateToken(rawToken: string) {
    const qrToken = await this.sessions.resolveToken(rawToken);
    if (!qrToken) {
      return { valid: false, reason: 'INVALID_QR_TOKEN', tokenState: 'INVALID_QR_TOKEN' };
    }
    const failure = this.checkToken(qrToken);
    const session = qrToken.session;
    const isWindowOver = new Date() > session.scheduledEnd;
    let tokenState: 'ACTIVE' | 'EXPIRED_TOKEN' | 'TOKEN_REVOKED' | 'SESSION_CLOSED' = 'ACTIVE';
    let effectiveFailure: AttemptFailureReason | undefined = failure ?? undefined;

    if (session.status === 'CLOSED' || session.status === 'CANCELLED' || isWindowOver) {
      tokenState = 'SESSION_CLOSED';
      effectiveFailure = 'SESSION_CLOSED';
    } else if (failure === 'TOKEN_REVOKED') {
      tokenState = 'TOKEN_REVOKED';
    } else if (failure === 'TOKEN_EXPIRED') {
      tokenState = 'EXPIRED_TOKEN';
    } else if (session.status !== 'OPEN') {
      tokenState = 'SESSION_CLOSED';
      effectiveFailure = 'SESSION_NOT_OPEN';
    }

    const lec = session.lecturer?.lecturer;
    const lecturerName = lec
      ? `${lec.title ? `${lec.title}. ` : ''}${lec.firstName} ${lec.lastName}`.trim()
      : session.lecturer?.email ?? 'Course Lecturer';

    return {
      valid: tokenState === 'ACTIVE',
      reason: effectiveFailure,
      tokenState,
      session: {
        id: session.id,
        title: session.title,
        status: session.status,
        scheduledStart: session.scheduledStart,
        scheduledEnd: session.scheduledEnd,
        qrRefreshSeconds: session.qrRefreshSeconds,
        lateAfterMinutes: session.lateAfterMinutes,
        requirePasskey: session.requirePasskey,
        requireLocation: session.requireLocation,
        requireSelfie: session.requireSelfie,
        allowManualVerification: session.allowManualVerification,
        course: session.course,
        venue: session.venue,
        lecturerName,
        expiresAt: qrToken.expiresAt,
      },
    };
  }

  /**
   * Step 3-4 of the non-negotiable flow: student enters university ID,
   * backend validates student status, course registration, duplicate check, and device status.
   */
  async checkStudentEligibility(rawToken: string, rawStudentNumber: string) {
    const validation = await this.validateToken(rawToken);
    if (!validation.valid || !validation.session) {
      return {
        eligible: false,
        reasonCode: validation.reason ?? 'SESSION_CLOSED',
        message: 'This attendance QR session is expired or closed.',
      };
    }

    const normalized = rawStudentNumber.trim();
    const student = await this.prisma.student.findFirst({
      where: { studentNumber: { equals: normalized, mode: 'insensitive' } },
      include: {
        user: {
          select: {
            id: true,
            email: true,
            status: true,
            credentials: { select: { id: true, status: true } },
          },
        },
        department: { select: { code: true, name: true } },
        devices: {
          include: { credential: { select: { id: true, status: true, lastUsedAt: true } } },
          orderBy: { createdAt: 'desc' },
        },
        replacementRequests: {
          where: { status: { in: ['PENDING', 'APPROVED'] } },
          orderBy: { createdAt: 'desc' },
          take: 1,
        },
      },
    });

    if (!student) {
      return {
        eligible: false,
        reasonCode: 'STUDENT_NOT_FOUND',
        message: `Student ID "${normalized.toUpperCase()}" was not found in the CUG student registry.`,
      };
    }

    if (student.status !== 'ACTIVE' || student.user.status !== 'ACTIVE') {
      return {
        eligible: false,
        reasonCode: 'STUDENT_INACTIVE',
        message: 'Your academic enrollment status is currently inactive or suspended. Contact Academic Registry.',
        student: {
          studentNumber: student.studentNumber,
          fullName: `${student.firstName} ${student.lastName}`,
          department: student.department?.name ?? null,
        },
      };
    }

    const sessionRow = await this.prisma.attendanceSession.findUnique({
      where: { id: validation.session.id },
      include: { course: true },
    });
    if (!sessionRow) {
      return { eligible: false, reasonCode: 'SESSION_NOT_FOUND', message: 'Session not found.' };
    }

    const registration = await this.prisma.courseRegistration.findFirst({
      where: {
        studentId: student.id,
        courseId: sessionRow.courseId,
        status: 'ENROLLED',
        ...(sessionRow.semester ? { semester: sessionRow.semester } : {}),
      },
    });

    if (!registration) {
      return {
        eligible: false,
        reasonCode: 'NOT_REGISTERED',
        message: `You are not registered for ${sessionRow.course.code} (${sessionRow.course.title}).`,
        student: {
          studentNumber: student.studentNumber,
          fullName: `${student.firstName} ${student.lastName}`,
          department: student.department?.name ?? null,
        },
      };
    }

    const existingRecord = await this.prisma.attendanceRecord.findUnique({
      where: { sessionId_studentId: { sessionId: sessionRow.id, studentId: student.id } },
    });
    if (existingRecord) {
      return {
        eligible: false,
        reasonCode: 'DUPLICATE_ATTENDANCE',
        message: `Attendance already recorded (${existingRecord.status}) for this session.`,
        existingStatus: existingRecord.status,
        student: {
          studentNumber: student.studentNumber,
          fullName: `${student.firstName} ${student.lastName}`,
          department: student.department?.name ?? null,
        },
      };
    }

    const pendingAttempt = await this.prisma.checkInAttempt.findFirst({
      where: {
        sessionId: sessionRow.id,
        studentId: student.id,
        verificationState: 'PENDING_REVIEW',
      },
    });
    if (pendingAttempt) {
      return {
        eligible: false,
        reasonCode: 'PENDING_VERIFICATION_EXISTS',
        message: 'Your manual verification request for this session is already awaiting lecturer review.',
        student: {
          studentNumber: student.studentNumber,
          fullName: `${student.firstName} ${student.lastName}`,
          department: student.department?.name ?? null,
        },
      };
    }

    const activeDevice = student.devices.find(
      (d) => d.status === 'ACTIVE' && d.credential?.status === 'ACTIVE',
    );
    const revokedDevice = student.devices.find(
      (d) => d.status === 'REVOKED' || d.credential?.status === 'REVOKED',
    );
    const hasAnyDeviceOrCred =
      student.devices.length > 0 || student.user.credentials.length > 0;
    const pendingReplacement = student.replacementRequests[0];

    const studentPayload = {
      id: student.id,
      studentNumber: student.studentNumber,
      fullName: `${student.firstName} ${student.lastName}`,
      program: student.program,
      yearLevel: student.yearLevel,
      department: student.department?.name ?? null,
    };

    if (sessionRow.requirePasskey && !activeDevice) {
      if (pendingReplacement) {
        return {
          eligible: false,
          reasonCode: 'DEVICE_PENDING_REPLACEMENT',
          deviceStatus: 'PENDING_REPLACEMENT',
          requiresBinding: false,
          message:
            pendingReplacement.status === 'APPROVED'
              ? 'Your device replacement has been approved. Complete your replacement passkey setup with the ICT Directorate code before checking in.'
              : 'Your device replacement request is awaiting ICT Directorate approval. Contact ICT Support if you need urgent assistance.',
          student: studentPayload,
        };
      }
      if (revokedDevice) {
        return {
          eligible: false,
          reasonCode: 'DEVICE_REVOKED',
          deviceStatus: 'REVOKED',
          requiresBinding: false,
          message:
            'Your registered smartphone passkey was revoked or suspended. For security, a new phone cannot be bound automatically—please visit the ICT Directorate Helpdesk for account recovery.',
          student: studentPayload,
        };
      }
      if (hasAnyDeviceOrCred) {
        return {
          eligible: false,
          reasonCode: 'DEVICE_UNAVAILABLE',
          deviceStatus: 'UNAVAILABLE',
          requiresBinding: false,
          message:
            'Your previously registered device is unavailable or suspended. Please contact the ICT Directorate Helpdesk for device recovery.',
          student: studentPayload,
        };
      }

      // First-time student: no device or credential has ever been bound.
      return {
        eligible: true,
        deviceStatus: 'UNBOUND',
        requiresBinding: true,
        message:
          'Student record found. First-time smartphone registration is required before submitting attendance.',
        student: studentPayload,
        device: null,
      };
    }

    return {
      eligible: true,
      deviceStatus: activeDevice ? 'ACTIVE' : 'UNBOUND',
      requiresBinding: false,
      message: activeDevice
        ? 'Enrollment and registered smartphone confirmed.'
        : 'Enrollment confirmed.',
      student: studentPayload,
      device: activeDevice
        ? {
            id: activeDevice.id,
            deviceLabel: activeDevice.deviceLabel ?? `Primary Smartphone (${student.firstName})`,
            platform: activeDevice.platform ?? 'Registered Smartphone',
            status: activeDevice.status,
            backupState: activeDevice.backupState ?? 'Single-device (Not backed up)',
          }
        : null,
    };
  }

  private async requireEligibleStudent(rawToken: string, studentNumber: string) {
    const validation = await this.validateToken(rawToken);
    if (!validation.valid || !validation.session) {
      throw new HttpException(
        'This attendance QR session is expired or closed.',
        HttpStatus.FORBIDDEN,
      );
    }
    const eligibility = await this.checkStudentEligibility(rawToken, studentNumber);
    if (!eligibility.eligible || !eligibility.student || !('id' in eligibility.student)) {
      throw new HttpException(
        eligibility.message ?? 'Student is not eligible for this session',
        HttpStatus.FORBIDDEN,
      );
    }
    return {
      session: validation.session,
      student: eligibility.student,
      requiresBinding: Boolean(eligibility.requiresBinding),
    };
  }

  async getCheckInRegistrationOptions(rawToken: string, studentNumber: string) {
    const { session, student, requiresBinding } = await this.requireEligibleStudent(
      rawToken,
      studentNumber,
    );
    if (!requiresBinding) {
      throw new HttpException(
        'This student already has an active registered device. Use passkey authentication instead.',
        HttpStatus.FORBIDDEN,
      );
    }
    return this.webauthn.registrationOptionsFirstTime(student.id, session.id);
  }

  async verifyCheckInRegistration(
    rawToken: string,
    dto: QrFirstTimeRegisterVerifyDto,
    meta: { userAgent?: string },
  ) {
    const { session, student, requiresBinding } = await this.requireEligibleStudent(
      rawToken,
      dto.studentNumber,
    );
    if (!requiresBinding) {
      throw new HttpException(
        'Device registration is only available for first-time unbound students.',
        HttpStatus.FORBIDDEN,
      );
    }
    return this.webauthn.verifyRegistrationFirstTime({
      studentId: student.id,
      sessionId: session.id,
      response: dto.response as unknown as RegistrationResponseJSON,
      platform: dto.platform,
      deviceLabel: dto.deviceLabel,
      userAgent: dto.userAgent ?? meta.userAgent,
    });
  }

  async getCheckInWebAuthnOptions(rawToken: string, studentNumber: string) {
    const { student, requiresBinding } = await this.requireEligibleStudent(
      rawToken,
      studentNumber,
    );
    if (requiresBinding) {
      throw new HttpException(
        'First-time device registration is required before passkey authentication.',
        HttpStatus.FORBIDDEN,
      );
    }
    const studentRow = await this.prisma.student.findUniqueOrThrow({
      where: { id: student.id },
    });
    return this.webauthn.authenticationOptionsForUserId(studentRow.userId);
  }

  /**
   * Public QR-first authoritative check-in endpoint.
   */
  async submitQrCheckIn(
    rawToken: string,
    dto: QrSubmitCheckInDto,
    meta: { ip?: string; userAgent?: string },
  ): Promise<CheckInOutcome> {
    const student = await this.prisma.student.findFirst({
      where: { studentNumber: { equals: dto.studentNumber.trim(), mode: 'insensitive' } },
      include: { user: { include: { role: true } } },
    });
    if (!student) {
      return {
        result: 'FAILED',
        failureReason: 'STUDENT_NOT_FOUND',
        message: 'Student index number not found.',
      };
    }
    const authUser: AuthUser = {
      ...student.user,
      roleName: student.user.role.name,
      permissions: [],
      studentId: student.id,
    };
    const outcome = await this.executeCheckInPipeline(authUser, rawToken, dto, meta);
    if (
      outcome.checks?.passkeyVerified &&
      (outcome.result === 'PRESENT' || outcome.result === 'LATE' || outcome.result === 'PENDING_REVIEW')
    ) {
      outcome.studentAccessToken = await this.jwt.signAsync({
        sub: student.userId,
        tv: student.user.tokenVersion,
        scope: 'student-history',
      });
    }
    return outcome;
  }

  /**
   * Authenticated check-in endpoint (kept compatible with existing clients & tests).
   */
  async checkIn(
    user: AuthUser,
    rawToken: string,
    dto: CheckInDto,
    meta: { ip?: string; userAgent?: string },
  ): Promise<CheckInOutcome> {
    return this.executeCheckInPipeline(user, rawToken, {
      studentNumber: '',
      response: dto.response,
      location: dto.location,
      selfie: dto.selfie,
    }, meta);
  }

  private async executeCheckInPipeline(
    user: AuthUser,
    rawToken: string,
    dto: QrSubmitCheckInDto,
    meta: { ip?: string; userAgent?: string },
  ): Promise<CheckInOutcome> {
    const student = await this.prisma.student.findUnique({ where: { userId: user.id } });
    if (!student) {
      throw new HttpException('No student profile for this account', HttpStatus.FORBIDDEN);
    }

    const qrToken = await this.sessions.resolveToken(rawToken);
    if (!qrToken) {
      return this.fail(null, null, 'INVALID_QR_TOKEN', 'Invalid check-in token', student.id, user.id, meta);
    }
    const session = qrToken.session;

    const tokenFailure = this.checkToken(qrToken);
    if (tokenFailure) {
      return this.fail(session.id, qrToken.id, tokenFailure, this.reasonMessage(tokenFailure), student.id, user.id, meta);
    }
    if (session.status !== 'OPEN') {
      const reason: AttemptFailureReason =
        session.status === 'CLOSED' || session.status === 'CANCELLED'
          ? 'SESSION_CLOSED'
          : 'SESSION_NOT_OPEN';
      return this.fail(session.id, qrToken.id, reason, `Session is ${session.status}`, student.id, user.id, meta);
    }
    if (new Date() > session.scheduledEnd) {
      return this.fail(session.id, qrToken.id, 'SESSION_CLOSED', 'Session window has ended', student.id, user.id, meta);
    }

    if (student.status !== 'ACTIVE' || user.status !== 'ACTIVE' || user.role.name !== 'STUDENT') {
      return this.fail(session.id, qrToken.id, 'STUDENT_INACTIVE', 'Student profile is not active', student.id, user.id, meta);
    }

    const registration = await this.prisma.courseRegistration.findFirst({
      where: {
        studentId: student.id,
        courseId: session.courseId,
        status: 'ENROLLED',
        ...(session.semester ? { semester: session.semester } : {}),
      },
    });
    if (!registration) {
      return this.fail(session.id, qrToken.id, 'NOT_REGISTERED', 'Not registered for this course', student.id, user.id, meta);
    }

    const existing = await this.prisma.attendanceRecord.findUnique({
      where: { sessionId_studentId: { sessionId: session.id, studentId: student.id } },
    });
    if (existing) {
      return this.fail(session.id, qrToken.id, 'DUPLICATE_ATTENDANCE', 'Attendance already recorded for this session', student.id, user.id, meta);
    }

    let credentialRowId: string | undefined;
    let deviceId: string | undefined;
    if (session.requirePasskey || dto.response || dto.bindingProofToken) {
      if (dto.response) {
        try {
          const auth = await this.webauthn.verifyAuthenticationForUserId(
            user.id,
            dto.response as unknown as AuthenticationResponseJSON,
          );
          credentialRowId = auth.credentialRowId;
          deviceId = auth.deviceId;
        } catch (err) {
          return this.fail(
            session.id,
            qrToken.id,
            'WEB_AUTHN_FAILED',
            (err as Error).message,
            student.id,
            user.id,
            meta,
          );
        }
      } else if (dto.bindingProofToken) {
        const proof = await this.webauthn.consumeCheckInBindingProof(dto.bindingProofToken);
        if (
          !proof ||
          proof.sessionId !== session.id ||
          proof.studentId !== student.id ||
          proof.userId !== user.id
        ) {
          return this.fail(
            session.id,
            qrToken.id,
            'WEB_AUTHN_FAILED',
            'Device binding proof expired or invalid. Please authenticate with your registered passkey.',
            student.id,
            user.id,
            meta,
          );
        }
        const boundDevice = await this.prisma.studentDevice.findUnique({
          where: { id: proof.deviceId },
          include: { credential: true },
        });
        if (
          !boundDevice ||
          boundDevice.status !== 'ACTIVE' ||
          boundDevice.credential.status !== 'ACTIVE' ||
          boundDevice.credential.id !== proof.credentialRowId
        ) {
          return this.fail(
            session.id,
            qrToken.id,
            'DEVICE_REVOKED',
            'Registered device is no longer active.',
            student.id,
            user.id,
            meta,
          );
        }
        await this.prisma.webAuthnCredential.update({
          where: { id: proof.credentialRowId },
          data: { lastUsedAt: new Date() },
        });
        credentialRowId = proof.credentialRowId;
        deviceId = proof.deviceId;
      } else {
        return this.fail(
          session.id,
          qrToken.id,
          'WEB_AUTHN_FAILED',
          'Passkey verification is required',
          student.id,
          user.id,
          meta,
        );
      }
    }

    const environment = this.config.get<string>('env') ?? process.env.NODE_ENV;
    const useTestLocation = dto.useTestLocation === true;
    if (
      useTestLocation &&
      ((environment !== 'development' && environment !== 'test') ||
        !session.title?.startsWith('TEST ONLY'))
    ) {
      throw new ForbiddenException(
        'Simulated locations are available only for TEST ONLY sessions in development/test environments.',
      );
    }

    const storedAnchor = await this.anchorFor(session.id);
    if (
      useTestLocation &&
      (storedAnchor?.latitude == null || storedAnchor.longitude == null)
    ) {
      throw new ForbiddenException('The TEST ONLY venue has no simulated location configured.');
    }
    const anchor = useTestLocation && storedAnchor
      ? { ...storedAnchor, calibrationStatus: 'CALIBRATED' }
      : storedAnchor;
    const loc = useTestLocation && anchor
      ? {
          latitude: anchor.latitude ?? undefined,
          longitude: anchor.longitude ?? undefined,
          accuracyMeters: 5,
        }
      : dto.location ?? {};
    const locationSimulated = useTestLocation;
    const locResult = this.location.verify(
      {
        latitude: typeof loc.latitude === 'number' ? loc.latitude : undefined,
        longitude: typeof loc.longitude === 'number' ? loc.longitude : undefined,
        accuracyMeters: typeof loc.accuracyMeters === 'number' ? loc.accuracyMeters : undefined,
      },
      anchor,
    );

    const locationPassed = !session.requireLocation || locResult.verified;
    const locationDetails: CheckInOutcome['locationDetails'] = {
      status: locResult.verified ? 'VERIFIED' : 'REJECTED',
      reason: locResult.reason,
      message: locResult.summary,
      distanceMeters: locResult.distanceMeters,
      accuracyMeters: locResult.accuracyMeters,
      radiusMeters: locResult.effectiveRadiusMeters,
      simulated: locationSimulated,
    };

    let selfieMeta: {
      selfieObjectKey?: string;
      selfieMimeType?: string;
      selfieSizeBytes?: number;
      selfieSha256?: string;
      selfieCapturedAt?: Date;
    } = {};

    if (dto.selfie?.dataBase64 && dto.selfie?.mimeType) {
      try {
        const buf = Buffer.from(dto.selfie.dataBase64, 'base64');
        const stored = await this.storage.putSelfie(session.id, student.id, buf, dto.selfie.mimeType);
        selfieMeta = {
          selfieObjectKey: stored.objectKey,
          selfieMimeType: dto.selfie.mimeType,
          selfieSizeBytes: stored.sizeBytes,
          selfieSha256: stored.sha256,
          selfieCapturedAt: dto.selfie.capturedAt ? new Date(dto.selfie.capturedAt) : new Date(),
        };
      } catch (err) {
        return this.fail(session.id, qrToken.id, 'SELFIE_REQUIRED', (err as Error).message, student.id, user.id, meta, {
          latitude: loc.latitude,
          longitude: loc.longitude,
          accuracyMeters: loc.accuracyMeters,
          locationVerified: locResult.verified,
          locationDistanceMeters: locResult.distanceMeters,
            locationSimulated,
        });
      }
    } else if (session.requireSelfie && locationPassed) {
      return this.fail(session.id, qrToken.id, 'SELFIE_REQUIRED', 'Selfie evidence is required', student.id, user.id, meta, {
        latitude: loc.latitude,
        longitude: loc.longitude,
        accuracyMeters: loc.accuracyMeters,
        locationVerified: locResult.verified,
        locationDistanceMeters: locResult.distanceMeters,
            locationSimulated,
      });
    }

    // Handle geofence failure: either flag for manual verification (PENDING_REVIEW) or fail
    if (!locationPassed) {
      if (dto.requestManualVerification && session.allowManualVerification) {
        const attempt = await this.prisma.checkInAttempt.create({
          data: {
            sessionId: session.id,
            qrTokenId: qrToken.id,
            studentId: student.id,
            credentialId: credentialRowId ?? null,
            deviceId: deviceId ?? null,
            result: 'PENDING_REVIEW',
            verificationState: 'PENDING_REVIEW',
            failureReason: 'LOCATION_FAILED',
            manualVerificationRequested: true,
            reviewNote: dto.manualVerificationNote?.trim() || locResult.summary,
            latitude: loc.latitude,
            longitude: loc.longitude,
            accuracyMeters: loc.accuracyMeters,
            locationVerified: false,
            locationDistanceMeters: locResult.distanceMeters,
            locationSimulated,
            ...selfieMeta,
            ipAddress: meta.ip,
            userAgent: meta.userAgent,
          },
        });
        this.realtime.emitToSession(session.id, 'attendance:pending', {
          attemptId: attempt.id,
          studentId: student.id,
          studentNumber: student.studentNumber,
          studentName: `${student.firstName} ${student.lastName}`,
          distanceMeters: locResult.distanceMeters,
          at: attempt.createdAt.toISOString(),
        });
        await this.audit.record({
          actorId: user.id,
          action: 'attendance.manual_verification_requested',
          entityType: 'CheckInAttempt',
          entityId: attempt.id,
          metadata: {
            sessionId: session.id,
            distanceMeters: locResult.distanceMeters,
            note: dto.manualVerificationNote,
          },
          ipAddress: meta.ip,
        });
        return {
          result: 'PENDING_REVIEW',
          message: 'Submitted for lecturer verification review. Your check-in is pending approval.',
          sessionId: session.id,
          attemptId: attempt.id,
          checkedInAt: attempt.createdAt.toISOString(),
          distanceMeters: locResult.distanceMeters,
          requiredRadiusMeters: locResult.effectiveRadiusMeters,
          locationDetails,
          checks: {
            passkeyVerified: !!credentialRowId,
            locationVerified: false,
            selfieCaptured: !!selfieMeta.selfieObjectKey,
            locationSimulated,
          },
        };
      }

      const failRes = await this.fail(
        session.id,
        qrToken.id,
        'LOCATION_FAILED',
        locResult.summary,
        student.id,
        user.id,
        meta,
        {
          latitude: loc.latitude,
          longitude: loc.longitude,
          accuracyMeters: loc.accuracyMeters,
          locationVerified: false,
          locationDistanceMeters: locResult.distanceMeters,
            locationSimulated,
        },
      );
      return {
        ...failRes,
        distanceMeters: locResult.distanceMeters,
        requiredRadiusMeters: locResult.effectiveRadiusMeters,
        locationDetails,
      };
    }

    const now = new Date();
    const lateAfterMs = (session.lateAfterMinutes ?? 15) * 60_000;
    const referenceStart = session.openedAt ?? session.scheduledStart;
    const status = now.getTime() > referenceStart.getTime() + lateAfterMs ? 'LATE' : 'PRESENT';

    try {
      const outcome = await this.prisma.$transaction(async (tx) => {
        const attempt = await tx.checkInAttempt.create({
          data: {
            sessionId: session.id,
            qrTokenId: qrToken.id,
            studentId: student.id,
            credentialId: credentialRowId ?? null,
            deviceId: deviceId ?? null,
            result: 'SUCCESS' as CheckInResult,
            verificationState: 'VERIFIED',
            latitude: loc.latitude,
            longitude: loc.longitude,
            accuracyMeters: loc.accuracyMeters,
            locationVerified: locResult.verified,
            locationDistanceMeters: locResult.distanceMeters,
            locationSimulated,
            ...selfieMeta,
            ipAddress: meta.ip,
            userAgent: meta.userAgent,
          },
        });
        const record = await tx.attendanceRecord.create({
          data: {
            sessionId: session.id,
            studentId: student.id,
            status,
            source: 'CHECK_IN',
            checkInAttemptId: attempt.id,
          },
        });
        return { attempt, record };
      });

      await this.realtime.emitCheckIn(session.id, {
        studentId: student.id,
        studentNumber: student.studentNumber,
        studentName: `${student.firstName} ${student.lastName}`,
        status,
        distanceMeters: locResult.distanceMeters,
        at: now.toISOString(),
      });
      await this.emitCounts(session.id);
      await this.notifications.notify({
        userId: user.id,
        type: 'SUCCESS',
        title: `Attendance ${status.toLowerCase()}`,
        body: `${session.course.code} — ${session.title ?? 'session'}`,
        data: { sessionId: session.id, recordId: outcome.record.id },
      });
      await this.audit.record({
        actorId: user.id,
        action: 'attendance.check_in',
        entityType: 'AttendanceRecord',
        entityId: outcome.record.id,
        metadata: { sessionId: session.id, status, deviceId },
        ipAddress: meta.ip,
      });

      return {
        result: status,
        message: `Checked in — ${status}`,
        sessionId: session.id,
        recordId: outcome.record.id,
        attemptId: outcome.attempt.id,
        confirmationReference: `ATT-${now.getFullYear()}-${outcome.record.id.slice(0, 6).toUpperCase()}`,
        checkedInAt: now.toISOString(),
        distanceMeters: locResult.distanceMeters,
        requiredRadiusMeters: locResult.effectiveRadiusMeters,
        locationDetails,
        checks: {
          passkeyVerified: !!credentialRowId,
          locationVerified: locResult.verified,
          selfieCaptured: !!selfieMeta.selfieObjectKey,
          locationSimulated,
        },
      };
    } catch (err) {
      if ((err as { code?: string }).code === 'P2002') {
        return this.fail(session.id, qrToken.id, 'DUPLICATE_ATTENDANCE', 'Attendance already recorded for this session', student.id, user.id, meta);
      }
      throw err;
    }
  }

  private checkToken(qrToken: {
    expiresAt: Date;
    revokedAt: Date | null;
  }): AttemptFailureReason | null {
    if (qrToken.revokedAt) return 'TOKEN_REVOKED';
    if (new Date() > qrToken.expiresAt) return 'TOKEN_EXPIRED';
    return null;
  }

  private reasonMessage(reason: AttemptFailureReason): string {
    return reason.replace(/_/g, ' ').toLowerCase();
  }

  private async anchorFor(sessionId: string) {
    const session = await this.prisma.attendanceSession.findUnique({
      where: { id: sessionId },
      include: { venue: true },
    });
    return session?.venue ?? null;
  }

  private async fail(
    sessionId: string | null,
    qrTokenId: string | null,
    reason: AttemptFailureReason,
    message: string,
    studentId: string | null,
    userId: string,
    meta: { ip?: string; userAgent?: string },
    extra?: Partial<Prisma.CheckInAttemptUncheckedCreateInput>,
  ): Promise<CheckInOutcome> {
    if (sessionId) {
      try {
        await this.prisma.checkInAttempt.create({
          data: {
            sessionId,
            qrTokenId,
            studentId,
            result: 'FAILED' as CheckInResult,
            verificationState: 'REJECTED',
            failureReason: reason,
            ipAddress: meta.ip,
            userAgent: meta.userAgent,
            ...extra,
          },
        });
      } catch {
        // Attempt logging must not mask the authoritative failure.
      }
    }
    await this.audit.record({
      actorId: userId,
      action: 'attendance.check_in_failed',
      entityType: 'CheckInAttempt',
      entityId: sessionId,
      metadata: { reason, studentId },
      ipAddress: meta.ip,
    });
    return { result: 'FAILED', failureReason: reason, message, sessionId: sessionId ?? undefined };
  }

  private async emitCounts(sessionId: string) {
    const grouped = await this.prisma.attendanceRecord.groupBy({
      by: ['status'],
      where: { sessionId },
      _count: { _all: true },
    });
    const counts = { PRESENT: 0, LATE: 0, ABSENT: 0, EXCUSED: 0 };
    for (const g of grouped) counts[g.status] = g._count._all;
    this.realtime.emitAttendanceCount({
      sessionId,
      present: counts.PRESENT,
      late: counts.LATE,
      absent: counts.ABSENT,
      excused: counts.EXCUSED,
      total: counts.PRESENT + counts.LATE + counts.ABSENT + counts.EXCUSED,
    });
  }
}
