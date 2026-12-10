'use client';

import { useQuery } from '@tanstack/react-query';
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
  course: { id: string; code?: string; title?: string };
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

  const query = useQuery({
    queryKey: ['lecturer-reports', user?.id],
    queryFn: () =>
      apiFetch<CourseReportRow[]>(
        `/reports/attendance${user?.role === 'LECTURER' ? `?lecturerId=${user.id}` : ''}`,
      ),
    enabled: Boolean(user),
  });

  const rows = query.data ?? [];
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
            onClick={() => void apiDownloadCsv('/reports/attendance/export', 'cug-attendance-roster.csv')}
          >
            <Download className="h-4 w-4" />
            Export CSV Roster
          </Button>
        </div>
      }
    >
      {query.isLoading ? (
        <LoadingState label="Generating attendance reports..." />
      ) : query.error ? (
        <ErrorBanner message={(query.error as Error).message} />
      ) : (
        <div className="space-y-6">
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
                    className="p-5 space-y-4 border-t-[3px] border-t-[#0F274A]"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="font-mono text-[13px] font-bold text-[#0F274A]">
                          {row.course.code ?? 'Course'}
                        </span>
                        <h2 className="text-[16px] font-bold text-[#0F172A]">
                          {row.course.title ?? ''}
                        </h2>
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
                          className="h-full bg-[#1D4ED8]"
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
                      <div className="rounded-[8px] bg-[#DBEAFE]/60 py-1.5">
                        <span className="text-[#1E3A8A] font-sans font-semibold">Excused</span>
                        <p className="font-bold text-[#1D4ED8] text-[14px]">{row.counts.EXCUSED}</p>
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
