'use client';

import Link from 'next/link';
import {
  BookOpen,
  CheckCircle2,
  Clock,
  FileWarning,
  Plus,
  QrCode,
  Radio,
  TrendingUp,
} from 'lucide-react';
import { DashboardShell, getLecturerNav } from '@/components/layout/dashboard-shell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, StatCard } from '@/components/ui/card';
import { EmptyState, ErrorBanner, LoadingState } from '@/components/ui/states';
import { useLecturerOverview } from '@/lib/lecturer-hooks';

export default function LecturerOverviewPage() {
  const overview = useLecturerOverview();
  const data = overview.data;
  const activeSession = data?.activeSessions[0];
  const totalEnrolled = (data?.courses ?? []).reduce((acc, c) => acc + c.enrolledCount, 0);

  return (
    <DashboardShell
      portalLabel="Lecturer Portal"
      allowedRoles={['LECTURER', 'ICT_ADMIN', 'ADMIN']}
      navItems={getLecturerNav(data?.pendingCasesCount ?? 0, activeSession?.id)}
      pageTitle="Lecturer Overview"
      pageSubtitle="Academic Year 2026/2027 · Semester 1 · Fiapre Campus"
      headerActions={
        <Link href="/lecturer/sessions/new">
          <Button variant="accent">
            <Plus className="h-4 w-4" aria-hidden="true" />
            Create Attendance Session
          </Button>
        </Link>
      }
    >
      {overview.isLoading ? (
        <LoadingState label="Loading lecturer dashboard..." />
      ) : overview.error ? (
        <ErrorBanner message={(overview.error as Error).message} />
      ) : (
        <>
          {/* Colourful KPI Row */}
          <section className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 items-stretch">
            <StatCard
              tone={activeSession ? 'green' : 'navy'}
              label="Active Session"
              value={activeSession ? activeSession.course.code : 'None'}
              badge={
                activeSession ? (
                  <Badge variant="success">Live</Badge>
                ) : (
                  <Badge variant="neutral">Idle</Badge>
                )
              }
              icon={<Radio className="h-4 w-4" aria-hidden="true" />}
              subtext={
                activeSession
                  ? `${activeSession._count.attendanceRecords} recorded check-ins`
                  : 'Launch a session to start check-in'
              }
            />

            <StatCard
              tone="blue"
              label="Course Attendance Rate"
              value={`${data?.weeklyAttendanceRate ?? 0}%`}
              icon={<TrendingUp className="h-4 w-4" aria-hidden="true" />}
              subtext={
                <span className="text-[#15803D] font-medium">
                  Across {data?.courses.length ?? 0} assigned courses
                </span>
              }
            />

            <StatCard
              tone={(data?.pendingCasesCount ?? 0) > 0 ? 'amber' : 'green'}
              label="Pending Verifications"
              value={data?.pendingCasesCount ?? 0}
              icon={<FileWarning className="h-4 w-4" aria-hidden="true" />}
              subtext={
                <Link
                  href="/lecturer/pending"
                  className="font-semibold text-[#0F274A] hover:text-[#B6191A] hover:underline"
                >
                  Review verification queue →
                </Link>
              }
            />

            <StatCard
              tone="navy"
              label="Assigned Courses"
              value={data?.courses.length ?? 0}
              icon={<BookOpen className="h-4 w-4" aria-hidden="true" />}
              subtext={`${totalEnrolled} total course registrations`}
            />
          </section>

          {/* Live Session Banner */}
          {activeSession && (
            <section className="bg-gradient-to-r from-[#0F274A] to-[#1B3A6B] text-white rounded-[16px] p-6 shadow-md flex flex-col md:flex-row md:items-center justify-between gap-4 border-l-[5px] border-l-[#B6191A]">
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#22C55E] ring-4 ring-[#22C55E]/25" aria-hidden="true" />
                  <span className="text-[12px] font-bold uppercase tracking-wide text-[#93C5FD]">
                    Session In Progress · {activeSession.venue?.name ?? 'Main Venue'}
                  </span>
                </div>
                <h2 className="font-headline text-[22px] font-bold">
                  {activeSession.course.code} — {activeSession.course.title}
                </h2>
                <p className="text-[14px] text-[#E2E8F0] tabular-nums">
                  {activeSession.title ?? 'Active Lecture'} ·{' '}
                  {activeSession._count.attendanceRecords} verified check-ins
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3 shrink-0">
                <Link href={`/lecturer/sessions/${activeSession.id}`}>
                  <Button variant="secondary">Manage Session</Button>
                </Link>
                <Link href={`/lecturer/sessions/${activeSession.id}/projector`}>
                  <Button variant="accent">
                    <QrCode className="h-4 w-4" />
                    Open Projector QR
                  </Button>
                </Link>
              </div>
            </section>
          )}

          {/* Course Attendance Breakdown Chart */}
          {(data?.courses ?? []).length > 0 && (
            <Card className="p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-headline text-[17px] font-bold text-[#0F274A]">
                    Course Attendance Performance
                  </h2>
                  <p className="text-[12px] text-[#475569]">
                    Comparison against the 75% university examination threshold
                  </p>
                </div>
                <Link href="/lecturer/reports">
                  <Button variant="secondary" size="sm">
                    Full Analytics
                  </Button>
                </Link>
              </div>
              <div className="space-y-3.5">
                {data!.courses.map((course) => {
                  const pct = Math.min(100, Math.round(course.avgAttendancePct));
                  const barColor =
                    pct >= 75
                      ? 'bg-[#15803D]'
                      : pct >= 60
                        ? 'bg-[#D97706]'
                        : 'bg-[#B6191A]';
                  return (
                    <div key={course.id} className="space-y-1.5">
                      <div className="flex items-center justify-between text-[13px]">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="font-mono font-bold text-[#0F274A]">
                            {course.code}
                          </span>
                          <span className="text-[#475569] truncate">{course.title}</span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-[12px] text-[#64748B] tabular-nums">
                            {course.enrolledCount} students
                          </span>
                          <Badge variant={pct >= 75 ? 'success' : 'warning'}>{pct}%</Badge>
                        </div>
                      </div>
                      <div className="w-full h-2.5 rounded-full bg-[#EEF2F7] overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all duration-300 ${barColor}`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </Card>
          )}

          {/* Recent / Today's Schedule */}
          <Card className="overflow-hidden">
            <header className="px-6 py-4 bg-[#F8FAFC] border-b border-[#E2E8F0] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Clock className="h-4 w-4 text-[#0F274A]" aria-hidden="true" />
                <h2 className="font-headline text-[17px] font-bold text-[#0F274A]">
                  Recent &amp; Scheduled Lecture Sessions
                </h2>
              </div>
              <Link href="/lecturer/courses">
                <Button variant="ghost" size="sm">
                  View Assigned Courses
                </Button>
              </Link>
            </header>
            {(data?.recentSessions ?? []).length === 0 ? (
              <div className="p-6">
                <EmptyState
                  title="No sessions created yet"
                  description="Launch your first attendance session for one of your assigned courses."
                  action={
                    <Link href="/lecturer/sessions/new">
                      <Button>Create Attendance Session</Button>
                    </Link>
                  }
                />
              </div>
            ) : (
              <div className="divide-y divide-[#E2E8F0]">
                {data!.recentSessions.slice(0, 8).map((sess) => (
                  <div
                    key={sess.id}
                    className="px-6 py-4 flex flex-wrap items-center justify-between gap-4 hover:bg-[#F8FAFC] transition-colors"
                  >
                    <div className="flex items-center gap-4 min-w-0">
                      <span className="font-mono text-[12px] font-semibold px-2.5 py-1 rounded-[6px] bg-[#E0E7FF] text-[#0F274A] tabular-nums shrink-0">
                        {new Date(sess.scheduledStart).toLocaleTimeString('en-GH', {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                      <div className="min-w-0">
                        <p className="text-[15px] font-semibold text-[#0F172A] truncate">
                          {sess.course.code} — {sess.course.title}
                        </p>
                        <p className="text-[12px] text-[#475569]">
                          {sess.venue?.name ?? 'Main Hall'} · {sess._count.attendanceRecords} records
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2.5">
                      <Badge
                        variant={
                          sess.status === 'OPEN'
                            ? 'success'
                            : sess.status === 'CLOSED'
                              ? 'neutral'
                              : 'info'
                        }
                      >
                        {sess.status === 'OPEN' ? (
                          <>
                            <CheckCircle2 className="h-3 w-3" />
                            Live Now
                          </>
                        ) : (
                          sess.status
                        )}
                      </Badge>
                      <Link href={`/lecturer/sessions/${sess.id}`}>
                        <Button variant="secondary" size="sm">
                          {sess.status === 'OPEN' ? 'Open Console' : 'Inspect'}
                        </Button>
                      </Link>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </>
      )}
    </DashboardShell>
  );
}
