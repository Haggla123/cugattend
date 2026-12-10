'use client';

import Link from 'next/link';
import { BookOpen, Plus } from 'lucide-react';
import { DashboardShell, getLecturerNav } from '@/components/layout/dashboard-shell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState, ErrorBanner, LoadingState } from '@/components/ui/states';
import { useLecturerOverview } from '@/lib/lecturer-hooks';

export default function LecturerCoursesPage() {
  const overview = useLecturerOverview();
  const data = overview.data;

  return (
    <DashboardShell
      portalLabel="Lecturer Portal"
      allowedRoles={['LECTURER', 'ICT_ADMIN', 'ADMIN']}
      navItems={getLecturerNav(data?.pendingCasesCount ?? 0, data?.activeSessions[0]?.id)}
      pageTitle="Assigned Courses"
      pageSubtitle="Courses assigned to you for Semester 1 · 2026/2027"
      headerActions={
        <Link href="/lecturer/sessions/new">
          <Button>
            <Plus className="h-4 w-4" />
            Create Attendance Session
          </Button>
        </Link>
      }
    >
      {overview.isLoading ? (
        <LoadingState label="Loading assigned courses..." />
      ) : overview.error ? (
        <ErrorBanner message={(overview.error as Error).message} />
      ) : (data?.courses ?? []).length === 0 ? (
        <EmptyState
          icon={<BookOpen className="h-6 w-6" />}
          title="No assigned courses"
          description="Ask ICT Directorate to assign courses to your lecturer profile."
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {data!.courses.map((course) => (
            <Card key={course.id} className="p-6 flex flex-col justify-between gap-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[13px] font-semibold text-[#0F274A]">
                    {course.code} · {course.section ?? 'Section A'}
                  </span>
                  <Badge variant={course.avgAttendancePct >= 75 ? 'success' : 'warning'}>
                    {course.avgAttendancePct}% Avg
                  </Badge>
                </div>
                <h2 className="font-headline text-[20px] font-semibold text-[#1B1B1E]">
                  {course.title}
                </h2>
                <p className="text-[13px] text-[#44474E] tabular-nums">
                  {course.enrolledCount} enrolled students · {course.sessionsCount} sessions held
                </p>
              </div>

              <div className="flex items-center justify-between gap-3 pt-3 border-t border-[#C4C6CF]">
                <Link href={`/lecturer/courses/${course.id}`}>
                  <Button variant="secondary" size="sm">
                    View Course
                  </Button>
                </Link>
                <Link href={`/lecturer/sessions/new?courseId=${course.id}`}>
                  <Button size="sm">Start Session</Button>
                </Link>
              </div>
            </Card>
          ))}
        </div>
      )}
    </DashboardShell>
  );
}
