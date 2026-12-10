'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeftRight,
  PlusCircle,
  Radio,
  Search,
  ShieldAlert,
  Users,
} from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useIctOverview } from '@/lib/admin-hooks';
import { DashboardShell, getAdminNav } from '@/components/layout/dashboard-shell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, StatCard } from '@/components/ui/card';
import { EmptyState, ErrorBanner, LoadingState } from '@/components/ui/states';

interface ReplacementRow {
  id: string;
  type: 'NORMAL' | 'LOST_COMPROMISED';
  reason: string;
  status: string;
  createdAt: string;
  student: { id: string; studentNumber: string; firstName: string; lastName: string };
  oldDevice?: { deviceLabel?: string | null; platform?: string | null } | null;
}

interface LookupStudent {
  id: string;
  studentNumber: string;
  firstName: string;
  lastName: string;
  program?: string | null;
  status: string;
  devices: Array<{ id: string; status: string; deviceLabel?: string | null }>;
}

export default function AdminOverviewPage() {
  const router = useRouter();
  const { user } = useAuth();
  const overview = useIctOverview();
  const [lookupInput, setLookupInput] = useState('');
  const [lookupResult, setLookupResult] = useState<LookupStudent | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [lookingUp, setLookingUp] = useState(false);

  const repQuery = useQuery({
    queryKey: ['admin-pending-replacements', user?.id],
    queryFn: () => apiFetch<ReplacementRow[]>('/devices/replacement-requests?status=PENDING'),
    enabled: Boolean(user && ['ICT_ADMIN', 'ADMIN'].includes(user.role)),
  });

  async function handleLookup(e: React.FormEvent) {
    e.preventDefault();
    if (!lookupInput.trim()) return;
    setLookupError(null);
    setLookupResult(null);
    setLookingUp(true);
    try {
      const stu = await apiFetch<LookupStudent>(
        `/students/lookup?studentNumber=${encodeURIComponent(lookupInput.trim())}`,
      );
      setLookupResult(stu);
    } catch (err) {
      setLookupError((err as Error).message);
    } finally {
      setLookingUp(false);
    }
  }

  const kpis = overview.data?.kpis;
  const pendingList = repQuery.data ?? [];
  const depts = overview.data?.departmentBreakdown ?? [];

  return (
    <DashboardShell
      portalLabel="ICT Directorate"
      allowedRoles={['ICT_ADMIN', 'ADMIN']}
      navItems={getAdminNav(kpis?.pendingReplacementsCount ?? pendingList.length)}
      pageTitle="Administrator Overview"
      pageSubtitle="Catholic University of Ghana · Campus Attendance & Device Governance"
      headerActions={
        <Link href="/admin/devices/register">
          <Button variant="accent">
            <PlusCircle className="h-4 w-4" aria-hidden="true" />
            Register Student Device
          </Button>
        </Link>
      }
    >
      {overview.isLoading ? (
        <LoadingState label="Loading ICT overview..." />
      ) : overview.error ? (
        <ErrorBanner message={(overview.error as Error).message} />
      ) : (
        <>
          {/* Colourful KPI Cards */}
          <section className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            <StatCard
              tone="blue"
              label="Active Students"
              value={kpis?.activeStudentsCount ?? 0}
              icon={<Users className="h-4 w-4" aria-hidden="true" />}
              subtext={
                <span className="text-[#15803D] font-semibold">
                  {kpis?.deviceBindingPct ?? 0}% smartphone passkey bound
                </span>
              }
            />
            <StatCard
              tone={(kpis?.pendingReplacementsCount ?? 0) > 0 ? 'amber' : 'green'}
              label="Pending Replacements"
              value={kpis?.pendingReplacementsCount ?? 0}
              icon={<ArrowLeftRight className="h-4 w-4" aria-hidden="true" />}
              subtext={
                <Link
                  href="/admin/replacements"
                  className="font-semibold text-[#0F274A] hover:text-[#B6191A] hover:underline"
                >
                  Review replacement queue →
                </Link>
              }
            />
            <StatCard
              tone="green"
              label="Live Lecture Sessions"
              value={kpis?.liveSessionsCount ?? 0}
              icon={<Radio className="h-4 w-4" aria-hidden="true" />}
              subtext={`Across ${kpis?.venuesCount ?? 0} calibrated campus venues`}
            />
            <StatCard
              tone={(kpis?.revokedDevicesCount ?? 0) > 0 ? 'red' : 'navy'}
              label="Revoked Devices"
              value={kpis?.revokedDevicesCount ?? 0}
              icon={<ShieldAlert className="h-4 w-4" aria-hidden="true" />}
              subtext={
                <Link
                  href="/admin/devices/revoke"
                  className="font-semibold text-[#B6191A] hover:underline"
                >
                  Emergency revocation console →
                </Link>
              }
            />
          </section>

          {/* Quick Student & Device Lookup */}
          <Card className="p-6 space-y-3 border-t-[3px] border-t-[#0F274A]">
            <h2 className="font-headline text-[17px] font-bold text-[#0F274A]">
              Quick Student &amp; Device Lookup
            </h2>
            <form onSubmit={handleLookup} className="flex flex-col sm:flex-row gap-3">
              <div className="relative flex-1 flex items-center">
                <Search className="h-4 w-4 text-[#64748B] absolute left-3.5" aria-hidden="true" />
                <input
                  type="search"
                  value={lookupInput}
                  onChange={(e) => setLookupInput(e.target.value)}
                  placeholder="Enter Student Index Number (e.g. CUG/23/0418)..."
                  className="w-full h-11 pl-10 pr-4 rounded-[8px] border border-[#CBD5E1] bg-white text-[14px] focus:border-[#0F274A] focus:outline-none focus:ring-2 focus:ring-[#0F274A]/15"
                />
              </div>
              <Button type="submit" loading={lookingUp}>
                Inspect Record
              </Button>
            </form>
            {lookupError && <ErrorBanner message={lookupError} />}
            {lookupResult && (
              <div className="p-4 rounded-[12px] bg-[#EFF6FF] border border-[#93C5FD] flex flex-wrap items-center justify-between gap-4">
                <div>
                  <p className="font-mono text-[12px] font-bold text-[#0F274A]">
                    {lookupResult.studentNumber}
                  </p>
                  <p className="text-[15px] font-bold text-[#0F172A]">
                    {lookupResult.firstName} {lookupResult.lastName}
                  </p>
                  <p className="text-[12px] text-[#475569]">
                    {lookupResult.program ?? 'Undergraduate'} · Active device:{' '}
                    {lookupResult.devices.find((d) => d.status === 'ACTIVE')?.deviceLabel ??
                      'None bound'}
                  </p>
                </div>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() =>
                      router.push(
                        `/admin/devices/register?student=${encodeURIComponent(lookupResult.studentNumber)}`,
                      )
                    }
                  >
                    Issue Registration Code
                  </Button>
                  <Button
                    size="sm"
                    onClick={() =>
                      router.push(
                        `/admin/devices?search=${encodeURIComponent(lookupResult.studentNumber)}`,
                      )
                    }
                  >
                    Open in Registry
                  </Button>
                </div>
              </div>
            )}
          </Card>

          {/* Department Attendance Overview Chart */}
          {depts.length > 0 && (
            <Card className="p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-headline text-[17px] font-bold text-[#0F274A]">
                    Department Attendance Overview
                  </h2>
                  <p className="text-[12px] text-[#475569]">
                    Live institutional attendance rates across academic departments
                  </p>
                </div>
                <Link href="/admin/reports">
                  <Button variant="secondary" size="sm">
                    View University Reports
                  </Button>
                </Link>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {depts.map((dept) => {
                  const rate = Math.min(100, Math.round(dept.attendanceRate));
                  const barColor =
                    rate >= 75
                      ? 'bg-[#15803D]'
                      : rate >= 60
                        ? 'bg-[#D97706]'
                        : 'bg-[#B6191A]';
                  return (
                    <div
                      key={dept.id}
                      className="rounded-[10px] border border-[#E2E8F0] bg-[#F8FAFC] p-4 space-y-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[12px] font-bold text-[#0F274A]">
                          {dept.code}
                        </span>
                        <Badge variant={rate >= 75 ? 'success' : 'warning'}>{rate}%</Badge>
                      </div>
                      <p className="text-[14px] font-semibold text-[#0F172A] truncate">
                        {dept.name}
                      </p>
                      <div className="w-full h-2 rounded-full bg-[#E2E8F0] overflow-hidden">
                        <div className={`h-full rounded-full ${barColor}`} style={{ width: `${rate}%` }} />
                      </div>
                      <p className="text-[11px] text-[#475569] tabular-nums">
                        {dept.studentsCount} students · {dept.coursesCount} courses
                      </p>
                    </div>
                  );
                })}
              </div>
            </Card>
          )}

          {/* Priority Replacement Queue */}
          <Card className="overflow-hidden">
            <header className="px-6 py-4 bg-[#F8FAFC] border-b border-[#E2E8F0] flex items-center justify-between">
              <h2 className="font-headline text-[17px] font-bold text-[#0F274A]">
                Pending Device Replacement Requests
              </h2>
              <Link href="/admin/replacements">
                <Button variant="ghost" size="sm">
                  View All {pendingList.length}
                </Button>
              </Link>
            </header>
            {pendingList.length === 0 ? (
              <div className="p-6">
                <EmptyState
                  title="No pending device replacements"
                  description="All student device replacement requests have been processed."
                />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead className="bg-[#EEF2F7] border-b border-[#CBD5E1]">
                    <tr>
                      <th className="px-6 py-3 text-[12px] font-bold uppercase tracking-wide text-[#0F274A]">
                        Student
                      </th>
                      <th className="px-6 py-3 text-[12px] font-bold uppercase tracking-wide text-[#0F274A]">
                        Current Device Label
                      </th>
                      <th className="px-6 py-3 text-[12px] font-bold uppercase tracking-wide text-[#0F274A]">
                        Authorisation State
                      </th>
                      <th className="px-6 py-3 text-[12px] font-bold uppercase tracking-wide text-[#0F274A]">
                        Reason
                      </th>
                      <th className="px-6 py-3 text-[12px] font-bold uppercase tracking-wide text-[#0F274A]">
                        Action
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8F0]">
                    {pendingList.map((row) => (
                      <tr key={row.id} className="hover:bg-[#F8FAFC] transition-colors">
                        <td className="px-6 py-4">
                          <span className="font-mono text-[12px] font-semibold text-[#0F274A]">
                            {row.student.studentNumber}
                          </span>
                          <span className="text-[14px] font-medium text-[#0F172A] ml-2">
                            {row.student.firstName} {row.student.lastName}
                          </span>
                        </td>
                        <td className="px-6 py-4 text-[13px] text-[#475569]">
                          {row.oldDevice?.deviceLabel ?? `Primary Smartphone (${row.student.firstName})`}
                        </td>
                        <td className="px-6 py-4 text-[13px] text-[#0F172A]">
                          {row.type === 'LOST_COMPROMISED'
                            ? 'Urgent Revoke + Auth'
                            : 'Needs ICT Approval'}
                        </td>
                        <td className="px-6 py-4">
                          <Badge
                            variant={row.type === 'LOST_COMPROMISED' ? 'danger' : 'warning'}
                          >
                            {row.type === 'LOST_COMPROMISED' ? 'Lost / Stolen' : 'Normal Upgrade'}
                          </Badge>
                        </td>
                        <td className="px-6 py-4">
                          <Link href={`/admin/replacements/${row.id}`}>
                            <Button size="sm">Review</Button>
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </>
      )}
    </DashboardShell>
  );
}
