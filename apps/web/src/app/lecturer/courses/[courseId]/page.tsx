'use client';

import { Suspense, use } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Plus } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { DashboardShell, getLecturerNav } from '@/components/layout/dashboard-shell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ErrorBanner, LoadingState } from '@/components/ui/states';
import { useLecturerOverview } from '@/lib/lecturer-hooks';

interface CourseDetailsResponse {
  course: {
    id: string;
    code: string;
    title: string;
    section?: string | null;
    credits: number;
    semester?: string | null;
    department?: { name: string } | null;
  };
  enrolledStudents: Array<{
    student: {
      id: string;
      studentNumber: string;
      firstName: string;
      lastName: string;
      yearLevel?: number | null;
    };
    attendedCount: number;
    totalSessions: number;
    attendancePct: number;
  }>;
  sessions: Array<{
    id: string;
    title?: string | null;
    scheduledStart: string;
    status: string;
    venue?: { name: string } | null;
    presentCount: number;
    pendingCount: number;
    enrolledCount: number;
  }>;
}

function CourseDetailsInner({ courseId }: { courseId: string }) {
  const overview = useLecturerOverview();
  const query = useQuery({
    queryKey: ['lecturer-course', courseId],
    queryFn: () => apiFetch<CourseDetailsResponse>(`/lecturer/courses/${courseId}`),
  });

  const data = query.data;

  return (
    <DashboardShell
      portalLabel="Lecturer Portal"
      allowedRoles={['LECTURER', 'ICT_ADMIN', 'ADMIN']}
      navItems={getLecturerNav(
        overview.data?.pendingCasesCount ?? 0,
        overview.data?.activeSessions[0]?.id,
      )}
      pageTitle={data ? `${data.course.code} — ${data.course.title}` : 'Course Details'}
      pageSubtitle={
        data
          ? `${data.course.section ?? 'Section A'} · ${data.enrolledStudents.length} Enrolled Students`
          : 'Loading course roster...'
      }
      headerActions={
        <div className="flex items-center gap-2.5">
          <Link href="/lecturer/courses">
            <Button variant="secondary" size="md">
              <ArrowLeft className="h-4 w-4" />
              All Courses
            </Button>
          </Link>
          <Link href={`/lecturer/sessions/new?courseId=${courseId}`}>
            <Button size="md">
              <Plus className="h-4 w-4" />
              New Session
            </Button>
          </Link>
        </div>
      }
    >
      {query.isLoading ? (
        <LoadingState label="Loading course details..." />
      ) : query.error ? (
        <ErrorBanner message={(query.error as Error).message} />
      ) : (
        data && (
          <div className="space-y-6">
            {/* Recent Attendance Sessions Table */}
            <Card className="overflow-hidden">
              <header className="px-6 py-4 border-b border-[#C4C6CF] flex items-center justify-between">
                <h2 className="text-[18px] font-semibold text-[#1B1B1E]">
                  Recent Attendance Sessions
                </h2>
                <span className="text-[12px] text-[#44474E]">
                  {data.sessions.length} total sessions
                </span>
              </header>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead className="bg-[#EEF2F7] border-b border-[#CBD5E1]">
                    <tr>
                      <th className="px-6 py-3 text-[12px] font-bold uppercase tracking-wide text-[#0F274A]">
                        Topic / Week
                      </th>
                      <th className="px-6 py-3 text-[12px] font-bold uppercase tracking-wide text-[#0F274A]">
                        Date &amp; Time
                      </th>
                      <th className="px-6 py-3 text-[12px] font-bold uppercase tracking-wide text-[#0F274A]">
                        Venue
                      </th>
                      <th className="px-6 py-3 text-[12px] font-bold uppercase tracking-wide text-[#0F274A]">
                        Attendance
                      </th>
                      <th className="px-6 py-3 text-[12px] font-bold uppercase tracking-wide text-[#0F274A]">
                        Status
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8F0]">
                    {data.sessions.map((s) => (
                      <tr key={s.id} className="hover:bg-[#F8FAFC] transition-colors">
                        <td className="px-6 py-4 text-[14px] font-medium text-[#1B1B1E]">
                          <Link
                            href={`/lecturer/sessions/${s.id}`}
                            className="text-[#0F274A] hover:underline"
                          >
                            {s.title ?? 'Lecture Session'}
                          </Link>
                        </td>
                        <td className="px-6 py-4 font-mono text-[12px] text-[#44474E] tabular-nums">
                          {new Date(s.scheduledStart).toLocaleString('en-GH', {
                            day: '2-digit',
                            month: 'short',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </td>
                        <td className="px-6 py-4 text-[13px] text-[#44474E]">
                          {s.venue?.name ?? 'Main Venue'}
                        </td>
                        <td className="px-6 py-4 font-mono text-[13px] tabular-nums">
                          {s.presentCount} / {s.enrolledCount}
                        </td>
                        <td className="px-6 py-4">
                          <Badge
                            variant={
                              s.status === 'OPEN'
                                ? 'danger'
                                : s.status === 'CLOSED'
                                  ? 'neutral'
                                  : 'info'
                            }
                          >
                            {s.status}
                          </Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>

            {/* Enrolled Students Eligibility Roster */}
            <Card className="overflow-hidden">
              <header className="px-6 py-4 border-b border-[#C4C6CF] flex items-center justify-between">
                <h2 className="text-[18px] font-semibold text-[#1B1B1E]">
                  Enrolled Student Eligibility
                </h2>
                <span className="text-[12px] text-[#44474E]">75% Exam Threshold</span>
              </header>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead className="bg-[#EEF2F7] border-b border-[#CBD5E1]">
                    <tr>
                      <th className="px-6 py-3 text-[12px] font-bold uppercase tracking-wide text-[#0F274A]">
                        Student ID
                      </th>
                      <th className="px-6 py-3 text-[12px] font-bold uppercase tracking-wide text-[#0F274A]">
                        Student Name
                      </th>
                      <th className="px-6 py-3 text-[12px] font-bold uppercase tracking-wide text-[#0F274A]">
                        Attended
                      </th>
                      <th className="px-6 py-3 text-[12px] font-bold uppercase tracking-wide text-[#0F274A]">
                        Rate
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8F0]">
                    {data.enrolledStudents.map((row) => (
                      <tr key={row.student.id} className="hover:bg-[#F8FAFC] transition-colors">
                        <td className="px-6 py-3.5 font-mono text-[12px] text-[#0F274A]">
                          {row.student.studentNumber}
                        </td>
                        <td className="px-6 py-3.5 text-[14px]">
                          {row.student.firstName} {row.student.lastName}
                        </td>
                        <td className="px-6 py-3.5 font-mono text-[13px] tabular-nums">
                          {row.attendedCount} / {row.totalSessions}
                        </td>
                        <td className="px-6 py-3.5">
                          <Badge variant={row.attendancePct >= 75 ? 'success' : 'warning'}>
                            {row.attendancePct}%
                          </Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          </div>
        )
      )}
    </DashboardShell>
  );
}

function CourseDetailsResolver({
  params,
}: {
  params: Promise<{ courseId: string }>;
}) {
  const { courseId } = use(params);
  return <CourseDetailsInner courseId={courseId} />;
}

export default function LecturerCourseDetailsPage({
  params,
}: {
  params: Promise<{ courseId: string }>;
}) {
  return (
    <Suspense fallback={<LoadingState label="Opening course details..." />}>
      <CourseDetailsResolver params={params} />
    </Suspense>
  );
}
