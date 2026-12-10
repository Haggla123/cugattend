'use client';

import { Suspense, use, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { QrCode, Search } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { connectSessionSocket } from '@/lib/realtime';
import { useLecturerOverview } from '@/lib/lecturer-hooks';
import { DashboardShell, getLecturerNav } from '@/components/layout/dashboard-shell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ErrorBanner, LoadingState } from '@/components/ui/states';

interface MonitoringResponse {
  session: {
    id: string;
    status: string;
    course: { code: string; title: string };
  };
  counts: {
    totalEnrolled: number;
    present: number;
    late: number;
    pendingReview: number;
    notCheckedIn: number;
    absent: number;
    excused: number;
  };
  roster: Array<{
    studentId: string;
    studentNumber: string;
    studentName: string;
    displayStatus: 'PRESENT' | 'LATE' | 'PENDING_REVIEW' | 'NOT_CHECKED_IN' | 'ABSENT' | 'EXCUSED';
    checkedInAt?: string | null;
    distanceMeters?: number | null;
  }>;
}

type FilterKey = 'ALL' | 'PRESENT' | 'LATE' | 'PENDING_REVIEW' | 'NOT_CHECKED_IN' | 'ABSENT';

function MonitoringInner({ sessionId }: { sessionId: string }) {
  const queryClient = useQueryClient();
  const overview = useLecturerOverview();
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<FilterKey>('ALL');

  const query = useQuery({
    queryKey: ['session-monitoring', sessionId],
    queryFn: () => apiFetch<MonitoringResponse>(`/sessions/${sessionId}/monitoring`),
    refetchInterval: 15_000,
  });

  useEffect(() => {
    const socket = connectSessionSocket(sessionId);
    if (!socket) return;
    const refresh = () => {
      void queryClient.invalidateQueries({ queryKey: ['session-monitoring', sessionId] });
    };
    socket.on('attendance:checkin', refresh);
    socket.on('attendance:count', refresh);
    socket.on('attendance:pending', refresh);
    return () => {
      socket.emit('session:leave', sessionId);
      socket.disconnect();
    };
  }, [sessionId, queryClient]);

  const data = query.data;

  const filteredRoster = useMemo(() => {
    const rows = data?.roster ?? [];
    return rows.filter((r) => {
      if (filter !== 'ALL' && r.displayStatus !== filter) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        return (
          r.studentNumber.toLowerCase().includes(q) || r.studentName.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [data?.roster, filter, search]);

  return (
    <DashboardShell
      portalLabel="Lecturer Portal"
      allowedRoles={['LECTURER', 'ICT_ADMIN', 'ADMIN']}
      navItems={getLecturerNav(overview.data?.pendingCasesCount ?? 0, sessionId)}
      pageTitle="Live Attendance Monitoring"
      pageSubtitle={
        data
          ? `${data.session.course.code} · Real-time student verification stream (${data.counts.present + data.counts.late} / ${data.counts.totalEnrolled})`
          : 'Loading stream...'
      }
      headerActions={
        <Link href={`/lecturer/sessions/${sessionId}/projector`}>
          <Button>
            <QrCode className="h-4 w-4" />
            Open Projector QR
          </Button>
        </Link>
      }
    >
      {query.isLoading ? (
        <LoadingState label="Loading live attendance roster..." />
      ) : query.error ? (
        <ErrorBanner message={(query.error as Error).message} />
      ) : (
        data && (
          <div className="space-y-5">
            {/* Search & Filter Pills */}
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="relative w-full max-w-sm flex items-center">
                <Search className="h-4 w-4 text-[#44474E] absolute left-3.5" aria-hidden="true" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search by Student ID or name..."
                  className="w-full min-h-[44px] pl-10 pr-3.5 rounded-[8px] bg-white border border-[#C4C6CF] text-[14px]"
                />
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                {[
                  { key: 'ALL' as const, label: `All (${data.counts.totalEnrolled})` },
                  { key: 'PRESENT' as const, label: `Present (${data.counts.present})` },
                  { key: 'LATE' as const, label: `Late (${data.counts.late})` },
                  {
                    key: 'PENDING_REVIEW' as const,
                    label: `Pending Review (${data.counts.pendingReview})`,
                  },
                  data.session.status === 'CLOSED'
                    ? { key: 'ABSENT' as const, label: `Absent (${data.counts.absent})` }
                    : {
                        key: 'NOT_CHECKED_IN' as const,
                        label: `Not Checked In (${data.counts.notCheckedIn})`,
                      },
                ].map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setFilter(tab.key)}
                    className={`px-3.5 py-2 rounded-full text-[12px] font-semibold cursor-pointer transition-colors ${
                      filter === tab.key
                        ? 'bg-[#176B3A] text-white'
                        : 'bg-white border border-[#C4C6CF] text-[#1B1B1E] hover:bg-[#F5F3F6]'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            <p className="text-[12px] text-[#44474E]">
              {data.session.status === 'CLOSED'
                ? 'Session closed: unchecked students have been processed into final Absent records.'
                : 'Session active: unchecked students remain Not Checked In. Final Absent statuses are assigned only after the session closes.'}
            </p>

            {/* Monitoring Table */}
            <Card className="overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead className="bg-[#EEF2F7] border-b border-[#CBD5E1]">
                    <tr>
                      <th className="px-6 py-3 text-[12px] font-bold uppercase tracking-wide text-[#176B3A]">
                        Student ID
                      </th>
                      <th className="px-6 py-3 text-[12px] font-bold uppercase tracking-wide text-[#176B3A]">
                        Student Name
                      </th>
                      <th className="px-6 py-3 text-[12px] font-bold uppercase tracking-wide text-[#176B3A]">
                        Check-In Time
                      </th>
                      <th className="px-6 py-3 text-[12px] font-bold uppercase tracking-wide text-[#176B3A]">
                        GPS Distance
                      </th>
                      <th className="px-6 py-3 text-[12px] font-bold uppercase tracking-wide text-[#176B3A]">
                        Status
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8F0]">
                    {filteredRoster.map((row) => (
                      <tr key={row.studentId} className="hover:bg-[#F8FAFC] transition-colors">
                        <td className="px-6 py-4 font-mono text-[12px] text-[#176B3A] tabular-nums">
                          {row.studentNumber}
                        </td>
                        <td className="px-6 py-4 text-[14px] text-[#1B1B1E]">
                          {row.studentName}
                        </td>
                        <td className="px-6 py-4 font-mono text-[12px] text-[#44474E] tabular-nums">
                          {row.checkedInAt
                            ? new Date(row.checkedInAt).toLocaleTimeString('en-GH')
                            : '—'}
                        </td>
                        <td className="px-6 py-4 font-mono text-[12px] tabular-nums">
                          {row.distanceMeters != null ? `${row.distanceMeters}m` : '—'}
                        </td>
                        <td className="px-6 py-4">
                          <Badge
                            variant={
                              row.displayStatus === 'PRESENT'
                                ? 'success'
                                : row.displayStatus === 'LATE' ||
                                    row.displayStatus === 'PENDING_REVIEW'
                                  ? 'warning'
                                  : row.displayStatus === 'ABSENT'
                                    ? 'danger'
                                    : row.displayStatus === 'EXCUSED'
                                      ? 'info'
                                      : 'neutral'
                            }
                          >
                            {row.displayStatus === 'NOT_CHECKED_IN'
                              ? 'Not Checked In'
                              : row.displayStatus === 'PENDING_REVIEW'
                                ? 'Pending Review'
                                : row.displayStatus}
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

function MonitoringResolver({
  params,
}: {
  params: Promise<{ sessionId: string }>;
}) {
  const { sessionId } = use(params);
  return <MonitoringInner sessionId={sessionId} />;
}

export default function MonitoringPage({
  params,
}: {
  params: Promise<{ sessionId: string }>;
}) {
  return (
    <Suspense fallback={<LoadingState label="Opening live monitoring..." />}>
      <MonitoringResolver params={params} />
    </Suspense>
  );
}
