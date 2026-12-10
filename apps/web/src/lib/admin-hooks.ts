'use client';

import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth';

export interface IctOverviewData {
  kpis: {
    activeStudentsCount: number;
    boundDevicesCount: number;
    deviceBindingPct: number;
    pendingReplacementsCount: number;
    liveSessionsCount: number;
    venuesCount: number;
    revokedDevicesCount: number;
  };
  departmentBreakdown: Array<{
    id: string;
    code: string;
    name: string;
    faculty: string;
    studentsCount: number;
    coursesCount: number;
    lecturersCount: number;
    attendanceRate: number;
    totalRecords: number;
  }>;
}

export function useIctOverview() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['ict-overview', user?.id],
    queryFn: () => apiFetch<IctOverviewData>('/reports/ict-overview'),
    enabled: Boolean(user && ['ICT_ADMIN', 'ADMIN'].includes(user.role)),
  });
}
