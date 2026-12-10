'use client';

import { Suspense, use, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { QRCodeSVG } from 'qrcode.react';
import {
  CheckCircle2,
  Clock,
  FileWarning,
  Maximize2,
  RefreshCw,
  StopCircle,
  Users,
} from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { connectSessionSocket } from '@/lib/realtime';
import { useLecturerOverview } from '@/lib/lecturer-hooks';
import { useBrowserOrigin } from '@/lib/use-origin';
import { DashboardShell, getLecturerNav } from '@/components/layout/dashboard-shell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, StatCard } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { ErrorBanner, LoadingState } from '@/components/ui/states';

interface MonitoringResponse {
  session: {
    id: string;
    title?: string | null;
    status: 'SCHEDULED' | 'OPEN' | 'CLOSED' | 'CANCELLED';
    scheduledStart: string;
    scheduledEnd: string;
    qrRefreshSeconds: number;
    course: { id: string; code: string; title: string; section?: string | null };
    venue?: { name: string; geoRadiusMeters?: number | null } | null;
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

function ActiveSessionInner({ sessionId }: { sessionId: string }) {
  const queryClient = useQueryClient();
  const overview = useLecturerOverview();
  const [qrToken, setQrToken] = useState<string | null>(null);
  const [secondsToRefresh, setSecondsToRefresh] = useState(30);
  const [confirmEndOpen, setConfirmEndOpen] = useState(false);
  const origin = useBrowserOrigin();

  const monQuery = useQuery({
    queryKey: ['session-monitoring', sessionId],
    queryFn: () => apiFetch<MonitoringResponse>(`/sessions/${sessionId}/monitoring`),
    refetchInterval: 15_000,
  });

  const issueQr = useCallback(async () => {
    const sess = monQuery.data?.session;
    if (!sess || (sess.status !== 'OPEN' && sess.status !== 'SCHEDULED')) return;
    const ttlSeconds = Math.max(120, (sess.qrRefreshSeconds ?? 30) * 4);
    const res = await apiFetch<{ token: string; qrRefreshSeconds: number }>(
      `/sessions/${sessionId}/qr`,
      { method: 'POST', body: JSON.stringify({ ttlSeconds }) },
    );
    setQrToken(res.token);
    setSecondsToRefresh(res.qrRefreshSeconds ?? 30);
  }, [monQuery.data?.session, sessionId]);

  useEffect(() => {
    const sess = monQuery.data?.session;
    if (sess?.status !== 'OPEN' || qrToken) return;
    let active = true;
    const ttlSeconds = Math.max(120, (sess.qrRefreshSeconds ?? 30) * 4);
    apiFetch<{ token: string; qrRefreshSeconds: number }>(`/sessions/${sessionId}/qr`, {
      method: 'POST',
      body: JSON.stringify({ ttlSeconds }),
    })
      .then((res) => {
        if (!active) return;
        setQrToken(res.token);
        setSecondsToRefresh(res.qrRefreshSeconds ?? 30);
      })
      .catch(() => {
        // Retry handled by interval or manual refresh
      });
    return () => {
      active = false;
    };
  }, [monQuery.data?.session, qrToken, sessionId]);

  // Countdown + auto-rotation
  useEffect(() => {
    if (monQuery.data?.session.status !== 'OPEN') return;
    const timer = setInterval(() => {
      setSecondsToRefresh((prev) => {
        if (prev <= 1) {
          void issueQr();
          return monQuery.data?.session.qrRefreshSeconds ?? 30;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [monQuery.data?.session.status, monQuery.data?.session.qrRefreshSeconds, issueQr]);

  // Socket.IO live check-in updates
  useEffect(() => {
    const socket = connectSessionSocket(sessionId);
    if (!socket) return;
    const refresh = () => {
      void queryClient.invalidateQueries({ queryKey: ['session-monitoring', sessionId] });
      void queryClient.invalidateQueries({ queryKey: ['lecturer-overview'] });
    };
    socket.on('attendance:checkin', refresh);
    socket.on('attendance:count', refresh);
    socket.on('attendance:pending', refresh);
    socket.on('session:status', refresh);
    return () => {
      socket.emit('session:leave', sessionId);
      socket.disconnect();
    };
  }, [sessionId, queryClient]);

  const closeMutation = useMutation({
    mutationFn: () => apiFetch(`/sessions/${sessionId}/close`, { method: 'POST' }),
    onSuccess: async () => {
      setConfirmEndOpen(false);
      await queryClient.invalidateQueries({ queryKey: ['session-monitoring', sessionId] });
      await queryClient.invalidateQueries({ queryKey: ['lecturer-overview'] });
    },
  });

  const openMutation = useMutation({
    mutationFn: () => apiFetch(`/sessions/${sessionId}/open`, { method: 'POST' }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['session-monitoring', sessionId] });
      await issueQr();
    },
  });

  const data = monQuery.data;
  const sess = data?.session;
  const latestCheckIns = (data?.roster ?? [])
    .filter((r) => r.checkedInAt)
    .sort((a, b) => new Date(b.checkedInAt!).getTime() - new Date(a.checkedInAt!).getTime())
    .slice(0, 6);

  const checkInUrl = qrToken ? `${origin}/check-in/${qrToken}` : '';
  const checkedInCount = (data?.counts.present ?? 0) + (data?.counts.late ?? 0);

  return (
    <DashboardShell
      portalLabel="Lecturer Portal"
      allowedRoles={['LECTURER', 'ICT_ADMIN', 'ADMIN']}
      navItems={getLecturerNav(overview.data?.pendingCasesCount ?? 0, sessionId)}
      pageTitle={sess ? `${sess.course.code} — ${sess.status === 'OPEN' ? 'Live Session' : sess.status}` : 'Attendance Session'}
      pageSubtitle={
        sess
          ? `${sess.title ?? 'Lecture'} · ${sess.venue?.name ?? 'Main Hall'} (${sess.venue?.geoRadiusMeters ?? 45}m Geofence)`
          : 'Loading session...'
      }
      headerActions={
        sess && (
          <div className="flex flex-wrap items-center gap-2.5">
            {sess.status === 'SCHEDULED' && (
              <Button loading={openMutation.isPending} onClick={() => openMutation.mutate()}>
                Open Session Now
              </Button>
            )}
            {sess.status === 'OPEN' && (
              <>
                <Link href={`/lecturer/sessions/${sessionId}/projector`}>
                  <Button variant="secondary">
                    <Maximize2 className="h-4 w-4" />
                    Projector QR View
                  </Button>
                </Link>
                <Button
                  variant="danger"
                  loading={closeMutation.isPending}
                  onClick={() => setConfirmEndOpen(true)}
                >
                  <StopCircle className="h-4 w-4" />
                  End Session
                </Button>
              </>
            )}
          </div>
        )
      }
    >
      {monQuery.isLoading ? (
        <LoadingState label="Loading live session console..." />
      ) : monQuery.error ? (
        <ErrorBanner message={(monQuery.error as Error).message} />
      ) : (
        data &&
        sess && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Large QR Code Panel */}
            <Card className="lg:col-span-5 p-6 rounded-[16px] flex flex-col items-center justify-between gap-5 border-t-[4px] border-t-[#176B3A]">
              <div className="w-full flex items-center justify-between">
                <Badge variant="navy">Dynamic QR Code</Badge>
                <Badge variant={sess.status === 'OPEN' ? 'success' : 'neutral'} className="font-mono tabular-nums">
                  {sess.status === 'OPEN' ? `Refreshes in ${secondsToRefresh}s` : sess.status}
                </Badge>
              </div>

              <div className="p-4 bg-white border-2 border-[#176B3A] rounded-[14px] shadow-sm">
                {sess.status === 'OPEN' && checkInUrl ? (
                  <QRCodeSVG value={checkInUrl} size={220} level="M" fgColor="#176B3A" />
                ) : (
                  <div className="w-[220px] h-[220px] flex items-center justify-center text-center text-[13px] text-[#475569] bg-[#F8FAFC] rounded-[8px] p-4">
                    {sess.status === 'OPEN'
                      ? 'Generating QR token...'
                      : `Session is ${sess.status}. QR check-in is closed.`}
                  </div>
                )}
              </div>

              {sess.status === 'OPEN' && qrToken && (
                <div className="w-full space-y-2.5">
                  <div className="w-full h-2 rounded-full bg-[#E2E8F0] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-[#176B3A] to-[#A87500] transition-all duration-1000"
                      style={{
                        width: `${Math.round((secondsToRefresh / (sess.qrRefreshSeconds || 30)) * 100)}%`,
                      }}
                    />
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <Link
                      href={`/check-in/${qrToken}`}
                      target="_blank"
                      className="font-mono text-[11px] text-[#A87500] hover:underline truncate"
                    >
                      /check-in/{qrToken.slice(0, 12)}...
                    </Link>
                    <Button size="sm" variant="secondary" onClick={() => void issueQr()}>
                      <RefreshCw className="h-3.5 w-3.5" />
                      Rotate Now
                    </Button>
                  </div>
                </div>
              )}
            </Card>

            {/* Live Attendance Stats & Recent Check-ins */}
            <div className="lg:col-span-7 flex flex-col gap-5">
              <section className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <StatCard
                  tone="green"
                  label="Checked In"
                  value={`${checkedInCount} / ${data.counts.totalEnrolled}`}
                  icon={<CheckCircle2 className="h-4 w-4" />}
                  subtext={`${
                    data.counts.totalEnrolled > 0
                      ? Math.round((checkedInCount / data.counts.totalEnrolled) * 1000) / 10
                      : 0
                  }% Present / Late`}
                />

                <StatCard
                  tone={data.counts.pendingReview > 0 ? 'amber' : 'navy'}
                  label="Pending Review"
                  value={data.counts.pendingReview}
                  icon={<FileWarning className="h-4 w-4" />}
                  subtext={
                    <Link
                      href="/lecturer/pending"
                      className="font-semibold text-[#176B3A] hover:underline"
                    >
                      Flagged GPS / Selfie →
                    </Link>
                  }
                />

                <StatCard
                  tone={sess.status === 'CLOSED' ? 'red' : 'blue'}
                  label={sess.status === 'CLOSED' ? 'Final Absent' : 'Not Checked In'}
                  value={sess.status === 'CLOSED' ? data.counts.absent : data.counts.notCheckedIn}
                  icon={sess.status === 'CLOSED' ? <Users className="h-4 w-4" /> : <Clock className="h-4 w-4" />}
                  subtext={`Closes ${new Date(sess.scheduledEnd).toLocaleTimeString('en-GH', {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}`}
                />
              </section>

              <Card className="overflow-hidden flex-1">
                <header className="px-5 py-3.5 bg-[#F8FAFC] border-b border-[#E2E8F0] flex items-center justify-between">
                  <h2 className="font-headline text-[16px] font-bold text-[#176B3A]">
                    Latest Check-Ins
                  </h2>
                  <Link href={`/lecturer/sessions/${sessionId}/monitoring`}>
                    <Button variant="ghost" size="sm">
                      View All {data.counts.totalEnrolled}
                    </Button>
                  </Link>
                </header>
                {latestCheckIns.length === 0 ? (
                  <div className="p-6 text-center text-[13px] text-[#475569]">
                    Waiting for students to scan the QR code...
                  </div>
                ) : (
                  <div className="divide-y divide-[#E2E8F0]">
                    {latestCheckIns.map((row) => (
                      <div
                        key={row.studentId}
                        className="px-5 py-3 flex items-center justify-between gap-3 hover:bg-[#F8FAFC]"
                      >
                        <div>
                          <p className="text-[14px] font-semibold text-[#0F172A]">
                            {row.studentName}
                          </p>
                          <p className="font-mono text-[12px] text-[#475569] tabular-nums">
                            {row.studentNumber} ·{' '}
                            {row.checkedInAt
                              ? new Date(row.checkedInAt).toLocaleTimeString('en-GH')
                              : '—'}
                          </p>
                        </div>
                        <Badge
                          variant={
                            row.displayStatus === 'PRESENT'
                              ? 'success'
                              : row.displayStatus === 'LATE' ||
                                  row.displayStatus === 'PENDING_REVIEW'
                                ? 'warning'
                                : 'neutral'
                          }
                        >
                          {row.displayStatus === 'PENDING_REVIEW'
                            ? 'Pending Review'
                            : row.displayStatus}
                        </Badge>
                      </div>
                    ))}
                  </div>
                )}
              </Card>
            </div>
          </div>
        )
      )}

      <ConfirmDialog
        open={confirmEndOpen}
        title="End Attendance Session?"
        description="Closing this session immediately revokes all active QR codes and marks any remaining 'Not Checked In' students as Absent."
        confirmLabel="End Session Now"
        variant="danger"
        loading={closeMutation.isPending}
        onConfirm={() => closeMutation.mutate()}
        onCancel={() => setConfirmEndOpen(false)}
      />
    </DashboardShell>
  );
}

function ActiveSessionResolver({
  params,
}: {
  params: Promise<{ sessionId: string }>;
}) {
  const { sessionId } = use(params);
  return <ActiveSessionInner sessionId={sessionId} />;
}

export default function ActiveSessionPage({
  params,
}: {
  params: Promise<{ sessionId: string }>;
}) {
  return (
    <Suspense fallback={<LoadingState label="Opening active session..." />}>
      <ActiveSessionResolver params={params} />
    </Suspense>
  );
}
