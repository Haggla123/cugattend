'use client';

import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth';

export interface LecturerOverviewData {
  lecturer: {
    id: string;
    staffNumber: string;
    firstName: string;
    lastName: string;
    title?: string | null;
    department?: { name: string } | null;
  } | null;
  courses: Array<{
    id: string;
    code: string;
    title: string;
    section?: string | null;
    semester?: string | null;
    enrolledCount: number;
    sessionsCount: number;
    avgAttendancePct: number;
  }>;
  activeSessions: Array<{
    id: string;
    title?: string | null;
    scheduledStart: string;
    scheduledEnd: string;
    status: string;
    course: { id: string; code: string; title: string; section?: string | null };
    venue?: { id: string; name: string; geoRadiusMeters?: number | null } | null;
    _count: { attendanceRecords: number; checkInAttempts: number };
  }>;
  recentSessions: Array<{
    id: string;
    title?: string | null;
    scheduledStart: string;
    scheduledEnd: string;
    status: string;
    course: { id: string; code: string; title: string; section?: string | null };
    venue?: { id: string; name: string; geoRadiusMeters?: number | null } | null;
    _count: { attendanceRecords: number; checkInAttempts: number };
  }>;
  pendingCasesCount: number;
  weeklyAttendanceRate: number;
}

export function useLecturerOverview() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['lecturer-overview', user?.id],
    queryFn: () => apiFetch<LecturerOverviewData>('/lecturer/overview'),
    enabled: Boolean(user && ['LECTURER', 'ICT_ADMIN', 'ADMIN'].includes(user.role)),
  });
}
