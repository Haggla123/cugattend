'use client';

import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { AlertTriangle, CheckCircle2, Clock, Download, Printer, Users } from 'lucide-react';
import { apiDownloadCsv, apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useLecturerOverview } from '@/lib/lecturer-hooks';
import { DashboardShell, getLecturerNav } from '@/components/layout/dashboard-shell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, StatCard } from '@/components/ui/card';
import { EmptyState, ErrorBanner, LoadingState } from '@/components/ui/states';

interface CourseReportRow {
  course: { id: string; code?: string; title?: string; section?: string | null };
  student?: { studentNumber: string; fullName: string } | null;
  semester?: string | null;
  sessions: number;
  counts: { PRESENT: number; LATE: number; ABSENT: number; EXCUSED: number };
  totalRecords: number;
  attendanceRate: number;
  eligibleStudents: number;
  belowThresholdStudents: number;
  thresholdPct: number;
}

export default function LecturerReportsPage() {
  const { user } = useAuth();
  const overview = useLecturerOverview();
  const [courseId, setCourseId] = useState('');
  const [semester, setSemester] = useState('');
  const [studentInput, setStudentInput] = useState('');
  const [studentNumber, setStudentNumber] = useState('');

  const allRowsQuery = useQuery({
    queryKey: ['lecturer-report-options', user?.id],
    queryFn: () => apiFetch<CourseReportRow[]>('/reports/attendance'),
    enabled: Boolean(user),
  });

  const reportParams = new URLSearchParams();
  if (courseId) reportParams.set('courseId', courseId);
  if (semester) reportParams.set('semester', semester);
  if (studentNumber) reportParams.set('studentNumber', studentNumber);
  const reportQueryString = reportParams.toString();
  const hasFilters = Boolean(reportQueryString);

  const query = useQuery({
    queryKey: ['lecturer-reports', user?.id, courseId, semester, studentNumber],
    queryFn: () => apiFetch<CourseReportRow[]>(`/reports/attendance?${reportQueryString}`),
    enabled: Boolean(user),
  });

  const rows = hasFilters ? query.data ?? [] : allRowsQuery.data ?? [];
  const reportsLoading = hasFilters ? query.isLoading : allRowsQuery.isLoading;
  const reportsError = hasFilters ? query.error : allRowsQuery.error;
  const semesters = [...new Set([
    ...(allRowsQuery.data ?? []).map((row) => row.semester).filter((value): value is string => Boolean(value)),
    ...(overview.data?.courses ?? []).map((course) => course.semester).filter((value): value is string => Boolean(value)),
  ])].sort().reverse();
  const totalBelow = rows.reduce((acc, r) => acc + r.belowThresholdStudents, 0);
  const totalEligible = rows.reduce((acc, r) => acc + r.eligibleStudents, 0);
  const totalRecords = rows.reduce((acc, r) => acc + r.totalRecords, 0);
  const avgRate = rows.length
    ? Math.round((rows.reduce((acc, r) => acc + r.attendanceRate, 0) / rows.length) * 10) / 10
    : 0;

  return (
    <DashboardShell
      portalLabel="Lecturer Portal"
      allowedRoles={['LECTURER', 'ICT_ADMIN', 'ADMIN']}
      navItems={getLecturerNav(
        overview.data?.pendingCasesCount ?? 0,
        overview.data?.activeSessions[0]?.id,
      )}
      pageTitle="Reports & Exports"
      pageSubtitle="Examination eligibility and semester attendance summaries"
      headerActions={
        <div className="flex flex-wrap items-center gap-2.5">
          <Button variant="secondary" onClick={() => window.print()}>
            <Printer className="h-4 w-4" />
            Export PDF Summary
          </Button>
          <Button
            variant="accent"
            onClick={() => void apiDownloadCsv(
              `/reports/attendance/export${reportQueryString ? `?${reportQueryString}` : ''}`,
              'cug-attendance-report.csv',
            )}
          >
            <Download className="h-4 w-4" />
            Download Filtered Report
          </Button>
        </div>
      }
    >
      {reportsLoading ? (
        <LoadingState label="Generating attendance reports..." />
      ) : reportsError ? (
        <ErrorBanner message={(reportsError as Error).message} />
      ) : (
        <div className="space-y-6">
          <Card className="grid gap-3 border-white/80 bg-white/60 p-4 backdrop-blur-xl md:grid-cols-4">
            <label className="grid gap-1 text-[12px] font-semibold text-[#475569]">
              Course / class
              <select value={courseId} onChange={(event) => setCourseId(event.target.value)} className="h-10 rounded-lg border border-[#CBD5E1] bg-white px-3 text-[13px] text-[#0F172A]">
                <option value="">All my courses</option>
                {(overview.data?.courses ?? []).map((course) => (
                  <option key={course.id} value={course.id}>
                    {course.code} · {course.section || 'Class'} · {course.title}
                  </option>
                ))}
              </select>
            </label>
            <label className="grid gap-1 text-[12px] font-semibold text-[#475569]">
              Semester
              <select value={semester} onChange={(event) => setSemester(event.target.value)} className="h-10 rounded-lg border border-[#CBD5E1] bg-white px-3 text-[13px] text-[#0F172A]">
                <option value="">All semesters</option>
                {semesters.map((value) => <option key={value} value={value}>{value}</option>)}
              </select>
            </label>
            <form className="contents" onSubmit={(event) => { event.preventDefault(); setStudentNumber(studentInput.trim().toUpperCase()); }}>
              <label className="grid gap-1 text-[12px] font-semibold text-[#475569]">
                Student ID (optional)
                <input value={studentInput} onChange={(event) => setStudentInput(event.target.value)} placeholder="e.g. CUG/23/0418" className="h-10 rounded-lg border border-[#CBD5E1] bg-white px-3 font-mono text-[13px] text-[#0F172A]" />
              </label>
              <div className="flex items-end gap-2">
                <Button type="submit" variant="secondary" className="min-h-10 flex-1">Apply</Button>
                <Button type="button" variant="ghost" className="min-h-10" onClick={() => { setCourseId(''); setSemester(''); setStudentInput(''); setStudentNumber(''); }}>Clear</Button>
              </div>
            </form>
          </Card>

          <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <StatCard
              tone="blue"
              label="Average Attendance Rate"
              value={`${avgRate}%`}
              icon={<Clock className="h-4 w-4" />}
              subtext={`Across ${rows.length} active course report${rows.length === 1 ? '' : 's'}`}
            />
            <StatCard
              tone="green"
              label="Exam Eligible Students"
              value={totalEligible}
              icon={<CheckCircle2 className="h-4 w-4" />}
              subtext={`Meeting ≥${rows[0]?.thresholdPct ?? 75}% attendance requirement`}
            />
            <StatCard
              tone={totalBelow > 0 ? 'red' : 'navy'}
              label="Below Threshold"
              value={totalBelow}
              icon={<Users className="h-4 w-4" />}
              subtext={`${totalRecords} total attendance records analysed`}
            />
          </section>

          <div
            role="alert"
            className="flex items-start gap-3 p-4 rounded-[12px] bg-[#FEF3C7] border border-[#FCD34D] text-[#78350F]"
          >
            <AlertTriangle className="h-5 w-5 shrink-0 mt-0.5 text-[#B45309]" />
            <p className="text-[14px]">
              <strong>Exam Eligibility Threshold ({rows[0]?.thresholdPct ?? 75}%):</strong>{' '}
              {totalBelow} student{totalBelow === 1 ? '' : 's'} across your courses currently fall
              below the attendance requirement.
            </p>
          </div>

          {rows.length === 0 ? (
            <EmptyState
              title="No attendance report data yet"
              description="Course analytics will populate automatically once attendance sessions record student check-ins."
            />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {rows.map((row) => {
                const total = Math.max(1, row.totalRecords);
                const presentPct = (row.counts.PRESENT / total) * 100;
                const latePct = (row.counts.LATE / total) * 100;
                const excusedPct = (row.counts.EXCUSED / total) * 100;
                const absentPct = (row.counts.ABSENT / total) * 100;

                return (
                  <Card
                    key={`${row.course.id}-${row.semester}`}
                    className="p-5 space-y-4 border-t-[3px] border-t-[#176B3A]"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="font-mono text-[13px] font-bold text-[#176B3A]">
                          {row.course.code ?? 'Course'}
                        </span>
                        <h2 className="text-[16px] font-bold text-[#0F172A]">
                          {row.course.title ?? ''}
                        </h2>
                        <p className="mt-1 text-[12px] text-[#64748B]">
                          {row.course.section ? `${row.course.section} · ` : ''}
                          {row.semester ?? 'Semester not set'} · {row.sessions} sessions
                        </p>
                        {row.student && (
                          <p className="mt-1 text-[12px] font-semibold text-[#176B3A]">
                            {row.student.fullName} · {row.student.studentNumber}
                          </p>
                        )}
                      </div>
                      <Badge variant={row.attendanceRate >= 75 ? 'success' : 'warning'}>
                        {row.attendanceRate}% Rate
                      </Badge>
                    </div>

                    {/* Stacked Status Distribution Chart */}
                    <div className="space-y-1.5">
                      <div className="w-full h-3 rounded-full bg-[#EEF2F7] overflow-hidden flex">
                        <div
                          className="h-full bg-[#15803D]"
                          style={{ width: `${presentPct}%` }}
                          title={`Present: ${row.counts.PRESENT}`}
                        />
                        <div
                          className="h-full bg-[#D97706]"
                          style={{ width: `${latePct}%` }}
                          title={`Late: ${row.counts.LATE}`}
                        />
                        <div
                          className="h-full bg-[#A87500]"
                          style={{ width: `${excusedPct}%` }}
                          title={`Excused: ${row.counts.EXCUSED}`}
                        />
                        <div
                          className="h-full bg-[#B6191A]"
                          style={{ width: `${absentPct}%` }}
                          title={`Absent: ${row.counts.ABSENT}`}
                        />
                      </div>
                      <div className="flex items-center justify-between text-[12px] text-[#475569] tabular-nums">
                        <span>
                          {row.eligibleStudents} /{' '}
                          {row.eligibleStudents + row.belowThresholdStudents} eligible (≥
                          {row.thresholdPct}%)
                        </span>
                        <span className="text-[#B6191A] font-semibold">
                          {row.belowThresholdStudents} below threshold
                        </span>
                      </div>
                    </div>

                    <div className="pt-3 border-t border-[#E2E8F0] grid grid-cols-4 gap-2 text-center text-[11px] font-mono tabular-nums">
                      <div className="rounded-[8px] bg-[#DCFCE7]/60 py-1.5">
                        <span className="text-[#14532D] font-sans font-semibold">Present</span>
                        <p className="font-bold text-[#15803D] text-[14px]">{row.counts.PRESENT}</p>
                      </div>
                      <div className="rounded-[8px] bg-[#FEF3C7]/70 py-1.5">
                        <span className="text-[#78350F] font-sans font-semibold">Late</span>
                        <p className="font-bold text-[#B45309] text-[14px]">{row.counts.LATE}</p>
                      </div>
                      <div className="rounded-[8px] bg-[#FEE2E2]/60 py-1.5">
                        <span className="text-[#991B1B] font-sans font-semibold">Absent</span>
                        <p className="font-bold text-[#B6191A] text-[14px]">{row.counts.ABSENT}</p>
                      </div>
                      <div className="rounded-[8px] bg-[#FFF2C6]/60 py-1.5">
                        <span className="text-[#664400] font-sans font-semibold">Excused</span>
                        <p className="font-bold text-[#A87500] text-[14px]">{row.counts.EXCUSED}</p>
                      </div>
                    </div>
                  </Card>
                );
              })}
            </div>
          )}
        </div>
      )}
    </DashboardShell>
  );
}
