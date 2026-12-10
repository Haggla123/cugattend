'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Clock3, ExternalLink, FlaskConical, RefreshCw, RotateCcw, Smartphone } from 'lucide-react';
import { QRCodeCanvas } from 'qrcode.react';
import { apiFetch } from '@/lib/api';
import { DashboardShell, getAdminNav } from '@/components/layout/dashboard-shell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ErrorBanner, LoadingState } from '@/components/ui/states';

type LabState = {
  student: {
    id: string;
    studentNumber: string;
    fullName: string;
    status: string;
    devices: Array<{ id: string; status: string; deviceLabel: string | null; boundAt: string | null }>;
    registrations: Array<{ course: { code: string; title: string } }>;
    attendance: Array<{ id: string; status: string; createdAt: string; session: { id: string; title: string; status: string } }>;
  };
  sessions: Array<{
    id: string; title: string | null; status: string; scheduledEnd: string;
    course: { code: string; title: string }; venue: { name: string } | null;
    _count: { attendanceRecords: number; checkInAttempts: number };
  }>;
};
type Issued = { session: { id: string; title: string }; qr: { token: string; checkInUrl: string; expiresAt: string } };

export default function TestLabPage() {
  const qc = useQueryClient();
  const [issued, setIssued] = useState<Issued | null>(null);
  const [error, setError] = useState('');
  const lab = useQuery({ queryKey: ['dev-test-lab'], queryFn: () => apiFetch<LabState>('/dev/test-lab'), retry: false });
  const create = useMutation({
    mutationFn: (stage: 'FIRST_TIME' | 'RETURNING') => apiFetch<Issued>('/dev/test-lab/sessions', { method: 'POST', body: JSON.stringify({ stage }) }),
    onSuccess: async (result) => { setError(''); setIssued(result); await qc.invalidateQueries({ queryKey: ['dev-test-lab'] }); },
    onError: (e) => setError((e as Error).message),
  });
  const reset = useMutation({
    mutationFn: (part: 'device' | 'attendance' | 'all') => apiFetch<LabState>('/dev/test-lab/reset', { method: 'POST', body: JSON.stringify({ part }) }),
    onSuccess: async (state) => { setError(''); setIssued(null); qc.setQueryData(['dev-test-lab'], state); await qc.invalidateQueries({ queryKey: ['dev-test-lab'] }); },
    onError: (e) => setError((e as Error).message),
  });
  const onReset = (part: 'device' | 'attendance' | 'all') => {
    const label = part === 'all' ? 'device and attendance test data' : `${part} test data`;
    if (window.confirm(`Reset the dedicated CUG-TEST-001 ${label}? No other student data will be changed.`)) reset.mutate(part);
  };

  return <DashboardShell portalLabel="ICT Directorate" allowedRoles={['ICT_ADMIN', 'ADMIN']} navItems={getAdminNav()} pageTitle="QR Test Lab" pageSubtitle="Isolated, development-only first-time and returning student check-ins">
    {error && <ErrorBanner message={error} />}
    {lab.isLoading && <LoadingState label="Loading isolated test fixtures…" />}
    {lab.isError && <Card className="p-5"><h2 className="font-semibold text-[#0F274A]">Test lab unavailable</h2><p className="mt-2 text-sm text-slate-600">{(lab.error as Error).message}. This tool is available only in development or test environments, to an authorized administrator. Run the database seed if test fixtures are missing.</p></Card>}
    {lab.data && <>
      <div className="grid gap-4 md:grid-cols-3">
        <Card className="p-5"><p className="text-xs font-bold uppercase tracking-wide text-slate-500">Test student</p><h2 className="mt-2 text-xl font-bold text-[#0F274A]">{lab.data.student.fullName}</h2><p className="mt-1 font-mono text-sm text-slate-600">{lab.data.student.studentNumber}</p><Badge variant="success" className="mt-3">{lab.data.student.status}</Badge></Card>
        <Card className="p-5"><p className="text-xs font-bold uppercase tracking-wide text-slate-500">Device binding</p><div className="mt-2 flex items-center gap-3"><div className="rounded-xl bg-sky-100 p-3 text-sky-800"><Smartphone className="h-5 w-5" /></div><div><p className="font-semibold text-[#0F274A]">{lab.data.student.devices.length ? 'Device registered' : 'First-time setup'}</p><p className="text-sm text-slate-500">{lab.data.student.devices[0]?.deviceLabel ?? 'No test device bound'}</p></div></div></Card>
        <Card className="p-5"><p className="text-xs font-bold uppercase tracking-wide text-slate-500">Test registration</p><h2 className="mt-2 font-semibold text-[#0F274A]">{lab.data.student.registrations[0]?.course.code ?? 'Not enrolled'}</h2><p className="mt-1 text-sm text-slate-600">{lab.data.student.registrations[0]?.course.title}</p><p className="mt-2 text-xs text-slate-500">Dedicated course and geofenced test venue</p></Card>
      </div>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
        <Card className="overflow-hidden"><div className="border-b border-slate-200/80 px-5 py-4"><h2 className="font-headline text-lg font-bold text-[#0F274A]">Test sessions</h2><p className="mt-1 text-sm text-slate-600">Create a fresh active session and a ten-minute QR token for each test run.</p></div>
          <div className="divide-y divide-slate-200/70">{(['FIRST_TIME', 'RETURNING'] as const).map((stage) => {
            const title = stage === 'FIRST_TIME' ? 'TEST ONLY — First Time Binding' : 'TEST ONLY — Returning Student';
            const session = lab.data.sessions.find((item) => item.title === title);
            return <div key={stage} className="flex flex-wrap items-center justify-between gap-4 px-5 py-4"><div><div className="flex items-center gap-2"><h3 className="font-semibold text-slate-900">{stage === 'FIRST_TIME' ? 'First-time device binding' : 'Returning student passkey'}</h3>{session?.status === 'OPEN' && <Badge variant="success">Active</Badge>}</div><p className="mt-1 text-sm text-slate-600">{session ? `${session.course.code} · ${session.venue?.name ?? 'Test venue'} · ${session._count.attendanceRecords} attendance records` : 'No session created yet'}</p></div><Button size="sm" loading={create.isPending && create.variables === stage} onClick={() => create.mutate(stage)}><RefreshCw className="h-4 w-4" />Generate fresh session &amp; QR</Button></div>;
          })}</div>
        </Card>

        <Card className="flex flex-col items-center p-5 text-center"><div className="flex items-center gap-2 text-[#0F274A]"><FlaskConical className="h-5 w-5"/><h2 className="font-headline text-lg font-bold">Scan from phone</h2></div>
          {issued ? <><p className="mt-2 text-sm text-slate-600">{issued.session.title}</p><div className="mt-4 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm"><QRCodeCanvas value={`${typeof window !== 'undefined' ? window.location.origin : ''}${issued.qr.checkInUrl}`} size={260} level="H" includeMargin /></div><p className="mt-3 inline-flex items-center gap-1 text-xs text-amber-800"><Clock3 className="h-3.5 w-3.5"/>Valid until {new Date(issued.qr.expiresAt).toLocaleTimeString()}</p><a className="mt-2 break-all text-xs text-sky-800 underline" href={`${typeof window !== 'undefined' ? window.location.origin : ''}${issued.qr.checkInUrl}`}>{`${typeof window !== 'undefined' ? window.location.origin : ''}${issued.qr.checkInUrl}`}</a><a className="mt-4 inline-flex h-9 items-center gap-2 rounded-lg border border-[#CBD5E1] bg-white/80 px-3 text-xs font-semibold text-[#0F274A] transition hover:bg-white" target="_blank" rel="noreferrer" href={`/dev/qr?token=${encodeURIComponent(issued.qr.token)}&expires=${encodeURIComponent(issued.qr.expiresAt)}`}><ExternalLink className="h-4 w-4"/>Open full-screen QR</a></> : <div className="mt-8 rounded-2xl border border-dashed border-slate-300 bg-white/40 px-6 py-10"><QrCodePlaceholder/><p className="mt-3 text-sm text-slate-500">Generate a new test session QR code to begin.</p></div>}
          <p className="mt-4 text-left text-xs leading-relaxed text-slate-500">For a phone scan, this machine&apos;s address must be reachable from the phone and WebAuthn must use a secure context (HTTPS, or localhost on the same device). The QR is generated from the current app URL.</p>
        </Card>
      </div>

      <div className="grid gap-5 xl:grid-cols-[1fr_auto]">
        <Card className="overflow-hidden"><div className="border-b border-slate-200/80 px-5 py-4"><h2 className="font-headline text-lg font-bold text-[#0F274A]">Test attendance results</h2></div>{lab.data.student.attendance.length ? <div className="divide-y divide-slate-200/70">{lab.data.student.attendance.map((row) => <div key={row.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3"><div className="flex items-center gap-3"><CheckCircle2 className="h-5 w-5 text-emerald-700"/><div><p className="font-medium">{row.session.title}</p><p className="text-xs text-slate-500">{new Date(row.createdAt).toLocaleString()}</p></div></div><Badge variant="success">{row.status}</Badge></div>)}</div> : <p className="px-5 py-8 text-center text-sm text-slate-500">No attendance has been recorded for the dedicated test student.</p>}</Card>
        <Card className="p-5"><h2 className="font-headline font-bold text-[#0F274A]">Development resets</h2><p className="mt-1 max-w-xs text-xs leading-relaxed text-slate-500">Resets are limited to CUG-TEST-001 and its dedicated sessions. Each action is written to the audit log.</p><div className="mt-4 flex flex-wrap gap-2 xl:flex-col"><Button size="sm" variant="secondary" loading={reset.isPending && reset.variables === 'device'} onClick={() => onReset('device')}><RotateCcw className="h-4 w-4"/>Reset device</Button><Button size="sm" variant="secondary" loading={reset.isPending && reset.variables === 'attendance'} onClick={() => onReset('attendance')}><RotateCcw className="h-4 w-4"/>Reset test attendance</Button><Button size="sm" variant="danger" loading={reset.isPending && reset.variables === 'all'} onClick={() => onReset('all')}><RotateCcw className="h-4 w-4"/>Reset both</Button></div></Card>
      </div>
    </>}
  </DashboardShell>;
}

function QrCodePlaceholder() {
  return <div aria-hidden="true" className="grid h-44 w-44 grid-cols-5 grid-rows-5 gap-2 opacity-25">{Array.from({ length: 25 }, (_, i) => <span key={i} className={`${[0,1,3,5,7,12,15,17,19,20,21,23,24].includes(i) ? 'bg-[#0F274A]' : 'bg-slate-300'} rounded-sm`} />)}</div>;
}
