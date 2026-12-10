'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { History, LogIn } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { StudentMobileShell } from '@/components/layout/student-mobile-shell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState, ErrorBanner, LoadingState } from '@/components/ui/states';

interface StudentAttendanceResponse {
  student: { id: string; studentNumber: string; fullName: string } | null;
  records: Array<{
    id: string;
    status: 'PRESENT' | 'LATE' | 'ABSENT' | 'EXCUSED';
    createdAt: string;
    session: {
      id: string;
      title?: string | null;
      scheduledStart: string;
      course: { id: string; code: string; title: string };
      venue?: { name: string } | null;
    };
  }>;
  pendingAttempts: Array<{
    id: string;
    createdAt: string;
    session: {
      id: string;
      course: { id: string; code: string; title: string };
      venue?: { name: string } | null;
    };
  }>;
  enrolledCourses: Array<{ id: string; code: string; title: string }>;
  summary: { attended: number; total: number; percentage: number };
}

export default function StudentHistoryPage() {
  const { user, loading: authLoading } = useAuth();
  const [selectedCourse, setSelectedCourse] = useState<string>('ALL');

  const query = useQuery({
    queryKey: ['student-history', user?.id],
    queryFn: () => apiFetch<StudentAttendanceResponse>('/attendance/mine'),
    enabled: Boolean(user),
  });

  const filteredRecords = useMemo(() => {
    const items = query.data?.records ?? [];
    if (selectedCourse === 'ALL') return items;
    return items.filter((r) => r.session.course.code === selectedCourse);
  }, [query.data?.records, selectedCourse]);

  if (authLoading) {
    return (
      <StudentMobileShell title="Attendance History" subtitle="Loading...">
        <LoadingState label="Loading student session..." />
      </StudentMobileShell>
    );
  }

  if (!user) {
    return (
      <StudentMobileShell title="Attendance History" subtitle="Sign in required">
        <Card className="p-6 text-center space-y-4">
          <div className="mx-auto w-12 h-12 rounded-full bg-[#D7E3FF] text-[#0F274A] flex items-center justify-center">
            <LogIn className="h-6 w-6" />
          </div>
          <div className="space-y-1">
            <h2 className="font-headline text-[18px] font-semibold text-[#1B1B1E]">
              Sign in to view your attendance history
            </h2>
            <p className="text-[13px] text-[#44474E]">
              Or complete a QR check-in in class to access your records directly.
            </p>
          </div>
          <Link href="/login?next=/student/history" className="block">
            <Button className="w-full">Sign In as Student</Button>
          </Link>
        </Card>
      </StudentMobileShell>
    );
  }

  const pct = query.data?.summary.percentage ?? 100;
  const studentNum = query.data?.student?.studentNumber ?? user.studentNumber ?? 'Student';

  return (
    <StudentMobileShell
      title="Attendance History"
      subtitle={`${studentNum} · Sem 1`}
      rightSlot={
        <span className="font-semibold text-[16px] text-[#0F274A] tabular-nums">
          {pct}%
        </span>
      }
    >
      {query.isLoading ? (
        <LoadingState label="Fetching attendance records..." />
      ) : query.error ? (
        <ErrorBanner message={(query.error as Error).message} />
      ) : (
        <>
          {/* Summary Banner */}
          <section className="bg-[#0F274A] text-white rounded-[12px] p-4 shadow-xs flex items-center justify-between gap-3">
            <div>
              <p className="text-[11px] font-semibold opacity-90">Semester Attendance</p>
              <p className="font-headline text-[24px] font-semibold tabular-nums mt-0.5">
                {query.data?.summary.attended ?? 0} / {query.data?.summary.total ?? 0} Lectures
              </p>
            </div>
            <span className="inline-flex items-center px-3 py-1 rounded-full bg-white text-[#0F274A] text-[11px] font-semibold shrink-0">
              {pct >= 75 ? 'Good Standing' : 'Below 75%'}
            </span>
          </section>

          {/* Course Filter Chips */}
          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            <button
              type="button"
              onClick={() => setSelectedCourse('ALL')}
              className={`px-3.5 py-1.5 rounded-full text-[11px] font-semibold whitespace-nowrap cursor-pointer ${
                selectedCourse === 'ALL'
                  ? 'bg-[#0F274A] text-white'
                  : 'bg-white border border-[#C4C6CF] text-[#44474E]'
              }`}
            >
              All Courses
            </button>
            {(query.data?.enrolledCourses ?? []).map((course) => (
              <button
                key={course.id}
                type="button"
                onClick={() => setSelectedCourse(course.code)}
                className={`px-3.5 py-1.5 rounded-full text-[11px] font-semibold whitespace-nowrap cursor-pointer ${
                  selectedCourse === course.code
                    ? 'bg-[#0F274A] text-white'
                    : 'bg-white border border-[#C4C6CF] text-[#44474E]'
                }`}
              >
                {course.code}
              </button>
            ))}
          </div>

          {/* Pending Verification Cases */}
          {(query.data?.pendingAttempts ?? []).length > 0 && (
            <div className="space-y-2">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-[#44474E]">
                Awaiting Lecturer Review
              </p>
              {query.data!.pendingAttempts.map((att) => (
                <Card key={att.id} className="p-4 flex items-start justify-between gap-3">
                  <div className="space-y-1">
                    <span className="font-mono text-[12px] text-[#0F274A]">
                      {att.session.course.code} · {att.session.course.title}
                    </span>
                    <p className="text-[12px] text-[#44474E]">
                      {new Date(att.createdAt).toLocaleString('en-GH')} ·{' '}
                      {att.session.venue?.name ?? 'Lecture Hall'}
                    </p>
                  </div>
                  <Badge variant="warning">Pending Review</Badge>
                </Card>
              ))}
            </div>
          )}

          {/* Attendance Log List */}
          {filteredRecords.length === 0 ? (
            <EmptyState
              icon={<History className="h-6 w-6" />}
              title="No attendance records yet"
              description="Scan your lecturer's QR code in class to record your first verified attendance."
            />
          ) : (
            <section className="flex flex-col gap-3">
              {filteredRecords.map((rec) => {
                const badgeVariant =
                  rec.status === 'PRESENT'
                    ? 'success'
                    : rec.status === 'LATE'
                      ? 'warning'
                      : rec.status === 'EXCUSED'
                        ? 'info'
                        : 'danger';
                const label =
                  rec.status === 'PRESENT'
                    ? 'Present'
                    : rec.status === 'LATE'
                      ? 'Late'
                      : rec.status === 'EXCUSED'
                        ? 'Excused'
                        : 'Absent';
                return (
                  <Card
                    key={rec.id}
                    className="p-4 flex items-start justify-between gap-3"
                  >
                    <div className="flex flex-col gap-1 min-w-0">
                      <span className="font-mono text-[12px] text-[#0F274A] truncate">
                        {rec.session.course.code} · {rec.session.course.title}
                      </span>
                      <p className="text-[12px] text-[#44474E]">
                        {new Date(rec.session.scheduledStart).toLocaleString('en-GH', {
                          day: '2-digit',
                          month: 'short',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}{' '}
                        · {rec.session.venue?.name ?? 'Lecture Hall'}
                      </p>
                    </div>
                    <Badge variant={badgeVariant}>{label}</Badge>
                  </Card>
                );
              })}
            </section>
          )}
        </>
      )}
    </StudentMobileShell>
  );
}
