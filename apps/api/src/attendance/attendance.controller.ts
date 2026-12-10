import {
  Body,
  Controller,
  Get,
  Headers,
  Ip,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { CurrentUser, AuthUser } from '../common/decorators/current-user.decorator';
import { Public } from '../common/decorators/public.decorator';
import { RequireStudentHistoryToken } from '../common/decorators/student-history-token.decorator';
import { SessionsService } from './sessions.service';
import { CheckinService } from './checkin.service';
import { RecordsService } from './records.service';
import { ReportsService } from './reports.service';
import {
  AttemptReviewDto,
  CheckInDto,
  CorrectRecordDto,
  CreateSessionDto,
  IssueQrDto,
  QrFirstTimeRegisterVerifyDto,
  QrSubmitCheckInDto,
  StudentEligibilityDto,
  StudentHistoryAccessDto,
  VerifyStudentHistoryAccessDto,
  UpdateSessionDto,
} from './dto/attendance.dto';

@ApiTags('attendance')
@ApiBearerAuth()
@Controller()
export class AttendanceController {
  constructor(
    private readonly sessions: SessionsService,
    private readonly checkin: CheckinService,
    private readonly records: RecordsService,
    private readonly reports: ReportsService,
  ) {}

  // ---- Sessions ----------------------------------------------------------

  @Post('sessions')
  @RequirePermissions('sessions.write')
  createSession(@CurrentUser() user: AuthUser, @Body() dto: CreateSessionDto) {
    return this.sessions.create(user, dto);
  }

  @Get('sessions')
  @RequirePermissions('sessions.read')
  listSessions(
    @Query('courseId') courseId?: string,
    @Query('lecturerId') lecturerId?: string,
    @Query('status') status?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('take') take?: string,
  ) {
    return this.sessions.list({
      courseId,
      lecturerId,
      status,
      from,
      to,
      take: take ? Number(take) : undefined,
    });
  }

  @Get('sessions/:id')
  @RequirePermissions('sessions.read')
  getSession(@Param('id', ParseUUIDPipe) id: string) {
    return this.sessions.findOne(id);
  }

  @Get('sessions/:id/monitoring')
  @RequirePermissions('attendance.read')
  sessionMonitoring(@Param('id', ParseUUIDPipe) id: string) {
    return this.records.getSessionMonitoring(id);
  }

  @Get('sessions/:id/pending-cases')
  @RequirePermissions('attendance.read')
  sessionPendingCases(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.records.listPendingCases(user, id);
  }

  @Post('sessions/:id/approve-valid')
  @RequirePermissions('attendance.correct')
  approveAllValid(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.records.approveAllValidForSession(user, id);
  }

  @Patch('sessions/:id')
  @RequirePermissions('sessions.write')
  updateSession(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateSessionDto,
  ) {
    return this.sessions.update(user, id, dto);
  }

  @Post('sessions/:id/open')
  @RequirePermissions('sessions.write')
  openSession(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.sessions.open(user, id);
  }

  @Post('sessions/:id/close')
  @RequirePermissions('sessions.write')
  closeSession(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.sessions.close(user, id);
  }

  @Post('sessions/:id/cancel')
  @RequirePermissions('sessions.manage')
  cancelSession(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.sessions.cancel(user, id);
  }

  // ---- QR tokens -----------------------------------------------------------

  @Post('sessions/:id/qr')
  @RequirePermissions('sessions.write')
  issueQr(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto?: IssueQrDto,
  ) {
    return this.sessions.issueQrToken(user, id, dto?.ttlSeconds);
  }

  @Get('sessions/:id/qr')
  @RequirePermissions('sessions.read')
  listQr(@Param('id', ParseUUIDPipe) id: string) {
    return this.sessions.listQrTokens(id);
  }

  @Post('qr-tokens/:id/revoke')
  @RequirePermissions('sessions.write')
  revokeQr(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.sessions.revokeQrToken(user, id);
  }

  // ---- QR-First Student Check-In (Public, token-scoped, throttled) ---------

  @Public()
  @Get('qr/:token/validate')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  validateQr(@Param('token') token: string) {
    return this.checkin.validateToken(token);
  }

  @Public()
  @Post('check-in/:token/eligibility')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  checkEligibility(@Param('token') token: string, @Body() dto: StudentEligibilityDto) {
    return this.checkin.checkStudentEligibility(token, dto.studentNumber);
  }

  @Public()
  @Post('check-in/:token/webauthn/options')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  checkInWebAuthnOptions(@Param('token') token: string, @Body() dto: StudentEligibilityDto) {
    return this.checkin.getCheckInWebAuthnOptions(token, dto.studentNumber);
  }

  @Public()
  @Post('check-in/:token/webauthn/register/options')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  checkInWebAuthnRegisterOptions(
    @Param('token') token: string,
    @Body() dto: StudentEligibilityDto,
  ) {
    return this.checkin.getCheckInRegistrationOptions(token, dto.studentNumber);
  }

  @Public()
  @Post('check-in/:token/webauthn/register/verify')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  checkInWebAuthnRegisterVerify(
    @Param('token') token: string,
    @Body() dto: QrFirstTimeRegisterVerifyDto,
    @Headers('user-agent') userAgent?: string,
  ) {
    return this.checkin.verifyCheckInRegistration(token, dto, { userAgent });
  }

  @Public()
  @Post('check-in/:token/submit')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  submitQrCheckIn(
    @Param('token') token: string,
    @Body() dto: QrSubmitCheckInDto,
    @Ip() ip: string,
    @Headers('user-agent') userAgent?: string,
  ) {
    return this.checkin.submitQrCheckIn(token, dto, { ip, userAgent });
  }

  @Public()
  @Post('student-access/webauthn/options')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  studentHistoryAccessOptions(@Body() dto: StudentHistoryAccessDto) {
    return this.checkin.studentHistoryAccessOptions(dto.studentNumber);
  }

  @Public()
  @Post('student-access/webauthn/verify')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  verifyStudentHistoryAccess(@Body() dto: VerifyStudentHistoryAccessDto, @Ip() ip: string) {
    return this.checkin.verifyStudentHistoryAccess(dto.studentNumber, dto.response, ip);
  }

  /** Authenticated check-in endpoint (kept for existing API consumers & integration tests). */
  @Post('check-in/:token')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  checkIn(
    @CurrentUser() user: AuthUser,
    @Param('token') token: string,
    @Body() dto: CheckInDto,
    @Ip() ip: string,
    @Headers('user-agent') userAgent?: string,
  ) {
    return this.checkin.checkIn(user, token, dto, { ip, userAgent });
  }

  // ---- Records & Verification Queue ----------------------------------------

  @Get('attendance/records')
  @RequirePermissions('attendance.read')
  listRecords(
    @CurrentUser() user: AuthUser,
    @Query('sessionId') sessionId?: string,
    @Query('studentId') studentId?: string,
    @Query('status') status?: string,
    @Query('courseId') courseId?: string,
    @Query('semester') semester?: string,
    @Query('take') take?: string,
    @Query('skip') skip?: string,
  ) {
    return this.records.list(user, {
      sessionId,
      studentId,
      status,
      courseId,
      semester,
      take: take ? Number(take) : undefined,
      skip: skip ? Number(skip) : undefined,
    });
  }

  @Get('attendance/mine')
  @RequireStudentHistoryToken()
  myRecords(@CurrentUser() user: AuthUser) {
    return this.records.mine(user);
  }

  @Get('attendance/pending-cases')
  @RequirePermissions('attendance.read')
  pendingCases(
    @CurrentUser() user: AuthUser,
    @Query('sessionId') sessionId?: string,
  ) {
    return this.records.listPendingCases(user, sessionId);
  }

  @Get('attendance/attempts/:attemptId/selfie')
  @RequirePermissions('attendance.read')
  async attemptSelfie(
    @CurrentUser() user: AuthUser,
    @Param('attemptId', ParseUUIDPipe) attemptId: string,
    @Res() res: Response,
  ) {
    const { buffer, mimeType } = await this.records.getAttemptSelfie(user, attemptId);
    res.setHeader('Content-Type', mimeType);
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(buffer);
  }

  @Post('attendance/attempts/:attemptId/approve')
  @RequirePermissions('attendance.correct')
  approveAttempt(
    @CurrentUser() user: AuthUser,
    @Param('attemptId', ParseUUIDPipe) attemptId: string,
    @Body() dto?: AttemptReviewDto,
  ) {
    return this.records.approvePendingAttempt(user, attemptId, dto?.note);
  }

  @Post('attendance/attempts/:attemptId/reject')
  @RequirePermissions('attendance.correct')
  rejectAttempt(
    @CurrentUser() user: AuthUser,
    @Param('attemptId', ParseUUIDPipe) attemptId: string,
    @Body() dto: AttemptReviewDto,
  ) {
    return this.records.rejectPendingAttempt(user, attemptId, dto.note ?? '');
  }

  @Get('attendance/sessions/:id/summary')
  @RequirePermissions('attendance.read')
  sessionSummary(@Param('id', ParseUUIDPipe) id: string) {
    return this.records.sessionSummary(id);
  }

  @Post('attendance/records/:id/correct')
  @RequirePermissions('attendance.correct')
  correctRecord(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CorrectRecordDto,
  ) {
    return this.records.correct(user, id, dto);
  }

  // ---- Lecturer & ICT Reports / Exports ------------------------------------

  @Get('lecturer/overview')
  @RequirePermissions('sessions.read')
  lecturerOverview(@CurrentUser() user: AuthUser) {
    return this.reports.lecturerOverview(user);
  }

  @Get('lecturer/courses/:courseId')
  @RequirePermissions('courses.read')
  lecturerCourseDetails(
    @CurrentUser() user: AuthUser,
    @Param('courseId', ParseUUIDPipe) courseId: string,
    @Query('semester') semester?: string,
  ) {
    return this.reports.lecturerCourseDetails(user, courseId, semester);
  }

  @Get('reports/attendance')
  @RequirePermissions('reports.read')
  courseReport(
    @CurrentUser() user: AuthUser,
    @Query('courseId') courseId?: string,
    @Query('semester') semester?: string,
    @Query('studentNumber') studentNumber?: string,
  ) {
    return this.reports.courseReport(user, { courseId, semester, studentNumber });
  }

  @Get('reports/attendance/export')
  @RequirePermissions('reports.read')
  async exportCsv(
    @CurrentUser() user: AuthUser,
    @Res() res: Response,
    @Query('courseId') courseId?: string,
    @Query('sessionId') sessionId?: string,
    @Query('semester') semester?: string,
    @Query('studentNumber') studentNumber?: string,
  ) {
    const csv = await this.reports.exportAttendanceCsv(user, {
      courseId,
      sessionId,
      semester,
      studentNumber,
    });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="cug-attendance-export.csv"');
    res.send(csv);
  }

  @Get('reports/ict-overview')
  @RequirePermissions('reports.read')
  ictOverview() {
    return this.reports.ictOverview();
  }

  @Get('reports/students/:studentId')
  @RequirePermissions('reports.read')
  studentReport(
    @CurrentUser() user: AuthUser,
    @Param('studentId', ParseUUIDPipe) studentId: string,
    @Query('semester') semester?: string,
  ) {
    return this.reports.studentReport(user, studentId, semester);
  }
}
