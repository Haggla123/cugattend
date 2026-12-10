'use client';

import { Building2, Download, Printer, Smartphone, Users } from 'lucide-react';
import { apiDownloadCsv } from '@/lib/api';
import { useIctOverview } from '@/lib/admin-hooks';
import { DashboardShell, getAdminNav } from '@/components/layout/dashboard-shell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, StatCard } from '@/components/ui/card';
import { ErrorBanner, LoadingState } from '@/components/ui/states';

export default function AdminReportsPage() {
  const overview = useIctOverview();
  const data = overview.data;

  return (
    <DashboardShell
      portalLabel="ICT Directorate"
      allowedRoles={['ICT_ADMIN', 'ADMIN']}
      navItems={getAdminNav(data?.kpis.pendingReplacementsCount ?? 0)}
      pageTitle="University-Wide Reports"
      pageSubtitle="Institutional attendance compliance and department breakdowns"
      headerActions={
        <div className="flex flex-wrap items-center gap-2.5">
          <Button variant="secondary" onClick={() => window.print()}>
            <Printer className="h-4 w-4" />
            Print Senate Summary
          </Button>
          <Button
            variant="accent"
            onClick={() =>
              void apiDownloadCsv('/reports/attendance/export', 'cug-senate-attendance-report.csv')
            }
          >
            <Download className="h-4 w-4" />
            Download Senate Report
          </Button>
        </div>
      }
    >
      {overview.isLoading ? (
        <LoadingState label="Aggregating university reports..." />
      ) : overview.error ? (
        <ErrorBanner message={(overview.error as Error).message} />
      ) : (
        data && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <StatCard
                tone="blue"
                label="Active Student Population"
                value={data.kpis.activeStudentsCount}
                icon={<Users className="h-4 w-4" />}
                subtext="Registered active student profiles"
              />
              <StatCard
                tone="green"
                label="Passkey Device Adoption"
                value={`${data.kpis.deviceBindingPct}%`}
                icon={<Smartphone className="h-4 w-4" />}
                subtext={`${data.kpis.boundDevicesCount} bound smartphones`}
              />
              <StatCard
                tone="navy"
                label="Campus Venues"
                value={data.kpis.venuesCount}
                icon={<Building2 className="h-4 w-4" />}
                subtext={`${data.kpis.liveSessionsCount} live sessions active now`}
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {data.departmentBreakdown.map((dept) => {
                const rate = Math.min(100, Math.round(dept.attendanceRate));
                const barColor =
                  rate >= 75
                    ? 'bg-[#15803D]'
                    : rate >= 60
                      ? 'bg-[#D97706]'
                      : 'bg-[#B6191A]';
                return (
                  <Card key={dept.id} className="p-6 space-y-3 border-t-[3px] border-t-[#176B3A]">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="text-[11px] font-semibold uppercase tracking-wide text-[#64748B]">
                          {dept.faculty}
                        </p>
                        <h2 className="font-headline text-[18px] font-bold text-[#176B3A]">
                          {dept.name} ({dept.code})
                        </h2>
                      </div>
                      <Badge variant={rate >= 75 ? 'success' : 'warning'}>
                        {dept.attendanceRate}%
                      </Badge>
                    </div>

                    <div className="w-full h-2.5 rounded-full bg-[#EEF2F7] overflow-hidden">
                      <div
                        className={`h-full rounded-full ${barColor}`}
                        style={{ width: `${rate}%` }}
                      />
                    </div>

                    <div className="flex items-center justify-between text-[12px] text-[#475569] tabular-nums pt-1">
                      <span>{dept.studentsCount} students</span>
                      <span>{dept.coursesCount} courses</span>
                      <span>{dept.totalRecords} attendance records</span>
                    </div>
                  </Card>
                );
              })}
            </div>
          </div>
        )
      )}
    </DashboardShell>
  );
}
