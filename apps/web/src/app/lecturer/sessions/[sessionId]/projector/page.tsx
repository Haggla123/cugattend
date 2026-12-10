'use client';

import { Suspense, use, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { QRCodeSVG } from 'qrcode.react';
import { GraduationCap, Minimize2 } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { connectSessionSocket } from '@/lib/realtime';
import { useBrowserOrigin } from '@/lib/use-origin';
import { LoadingState } from '@/components/ui/states';

interface MonitoringResponse {
  session: {
    id: string;
    title?: string | null;
    status: string;
    scheduledEnd: string;
    qrRefreshSeconds: number;
    course: { code: string; title: string; section?: string | null };
    venue?: { name: string } | null;
    lecturer?: { lecturer?: { firstName: string; lastName: string; title?: string | null } | null };
  };
  counts: {
    totalEnrolled: number;
    present: number;
    late: number;
  };
}

function ProjectorInner({ sessionId }: { sessionId: string }) {
  const queryClient = useQueryClient();
  const [qrToken, setQrToken] = useState<string | null>(null);
  const [secondsToRefresh, setSecondsToRefresh] = useState(30);
  const origin = useBrowserOrigin();
  const [timeLeft, setTimeLeft] = useState('--:--');

  const query = useQuery({
    queryKey: ['session-monitoring', sessionId],
    queryFn: () => apiFetch<MonitoringResponse>(`/sessions/${sessionId}/monitoring`),
    refetchInterval: 15_000,
  });

  const issueQr = useCallback(async () => {
    const sess = query.data?.session;
    if (!sess || sess.status !== 'OPEN') return;
    const ttlSeconds = Math.max(120, (sess.qrRefreshSeconds ?? 30) * 4);
    const res = await apiFetch<{ token: string; qrRefreshSeconds: number }>(
      `/sessions/${sessionId}/qr`,
      { method: 'POST', body: JSON.stringify({ ttlSeconds }) },
    );
    setQrToken(res.token);
    setSecondsToRefresh(res.qrRefreshSeconds ?? 30);
  }, [query.data?.session, sessionId]);

  useEffect(() => {
    const sess = query.data?.session;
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
        // Retry handled by rotation interval
      });
    return () => {
      active = false;
    };
  }, [query.data?.session, qrToken, sessionId]);

  useEffect(() => {
    const sess = query.data?.session;
    if (!sess || sess.status !== 'OPEN') return;
    const t = setInterval(() => {
      setSecondsToRefresh((p) => {
        if (p <= 1) {
          void issueQr();
          return sess.qrRefreshSeconds ?? 30;
        }
        return p - 1;
      });
      const diff = Math.max(
        0,
        Math.floor((new Date(sess.scheduledEnd).getTime() - Date.now()) / 1000),
      );
      setTimeLeft(
        `${String(Math.floor(diff / 60)).padStart(2, '0')}:${String(diff % 60).padStart(2, '0')}`,
      );
    }, 1000);
    return () => clearInterval(t);
  }, [query.data?.session, issueQr]);

  useEffect(() => {
    const socket = connectSessionSocket(sessionId);
    if (!socket) return;
    const refresh = () => {
      void queryClient.invalidateQueries({ queryKey: ['session-monitoring', sessionId] });
    };
    socket.on('attendance:checkin', refresh);
    socket.on('attendance:count', refresh);
    return () => {
      socket.emit('session:leave', sessionId);
      socket.disconnect();
    };
  }, [sessionId, queryClient]);

  if (query.isLoading || !query.data) {
    return (
      <div className="min-h-screen bg-[#176B3A] text-white flex items-center justify-center p-8">
        <LoadingState label="Opening Projector View..." />
      </div>
    );
  }

  const { session, counts } = query.data;
  const lec = session.lecturer?.lecturer;
  const lecName = lec
    ? `${lec.title ? `${lec.title}. ` : ''}${lec.firstName} ${lec.lastName}`
    : 'Course Lecturer';

  return (
    <div className="min-h-screen bg-[#176B3A] text-white flex flex-col justify-between p-6 sm:p-10">
      <div className="max-w-6xl w-full mx-auto flex-1 flex flex-col justify-between gap-8">
        {/* Projector Top Header */}
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-[10px] bg-white text-[#176B3A] flex items-center justify-center">
              <GraduationCap className="h-6 w-6" aria-hidden="true" />
            </div>
            <div>
              <p className="font-headline text-[18px] font-semibold">
                CUG Attend · Catholic University of Ghana
              </p>
              <p className="text-[14px] text-[#DDF1E3]">
                Point your smartphone camera at the QR code to check in
              </p>
            </div>
          </div>
          <Link
            href={`/lecturer/sessions/${sessionId}`}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-[8px] bg-white text-[#176B3A] text-[14px] font-semibold hover:bg-[#DDF1E3] transition-colors"
          >
            <Minimize2 className="h-4 w-4" aria-hidden="true" />
            Exit Projector View
          </Link>
        </header>

        {/* Center QR + Session Info */}
        <main className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-center my-auto">
          <div className="lg:col-span-6 flex justify-center">
            <div className="bg-white p-8 rounded-[20px] shadow-lg flex flex-col items-center gap-4 text-[#1B1B1E]">
              {qrToken ? (
                <QRCodeSVG
                  value={`${origin}/check-in/${qrToken}`}
                  size={300}
                  level="M"
                  fgColor="#176B3A"
                />
              ) : (
                <div className="w-[300px] h-[300px] flex items-center justify-center">
                  Generating QR...
                </div>
              )}
              <div className="w-full flex flex-col gap-1.5">
                <div className="w-full h-2.5 rounded-full bg-[#E3E2E5] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[#176B3A] transition-all duration-1000"
                    style={{
                      width: `${Math.round((secondsToRefresh / (session.qrRefreshSeconds || 30)) * 100)}%`,
                    }}
                  />
                </div>
                <p className="font-mono text-[12px] text-[#44474E] text-center tabular-nums">
                  Code refreshes in {secondsToRefresh} seconds
                </p>
              </div>
            </div>
          </div>

          <div className="lg:col-span-6 flex flex-col gap-6">
            <div className="flex flex-col gap-2">
              <span className="font-mono text-[14px] text-[#DDF1E3]">
                {session.course.code} · {session.course.section ?? 'SECTION A'}
              </span>
              <h1 className="font-headline text-[36px] sm:text-[40px] font-bold leading-tight">
                {session.course.title}
              </h1>
              <p className="text-[16px] text-[#DDF1E3]">
                {lecName} · {session.venue?.name ?? 'Main Venue'}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="bg-[#3F6D4C]/40 border border-[#DDF1E3]/30 rounded-[12px] p-5">
                <p className="text-[12px] font-semibold text-[#DDF1E3]">Students Present</p>
                <p className="font-headline text-[36px] font-bold tabular-nums mt-1">
                  {counts.present + counts.late} / {counts.totalEnrolled}
                </p>
              </div>
              <div className="bg-[#3F6D4C]/40 border border-[#DDF1E3]/30 rounded-[12px] p-5">
                <p className="text-[12px] font-semibold text-[#DDF1E3]">Time Remaining</p>
                <p className="font-headline text-[36px] font-bold tabular-nums mt-1">
                  {timeLeft}
                </p>
              </div>
            </div>
          </div>
        </main>

        <footer className="flex flex-wrap items-center justify-between gap-2 pt-4 border-t border-[#DDF1E3]/20 text-[13px] text-[#DDF1E3]">
          <span className="font-mono">Session ID: {session.id.slice(0, 8).toUpperCase()}</span>
          <span>Passkey + Geofence + Live Selfie Enabled</span>
        </footer>
      </div>
    </div>
  );
}

function ProjectorResolver({
  params,
}: {
  params: Promise<{ sessionId: string }>;
}) {
  const { sessionId } = use(params);
  return <ProjectorInner sessionId={sessionId} />;
}

export default function ProjectorPage({
  params,
}: {
  params: Promise<{ sessionId: string }>;
}) {
  return (
    <Suspense fallback={<LoadingState label="Opening Projector..." />}>
      <ProjectorResolver params={params} />
    </Suspense>
  );
}
