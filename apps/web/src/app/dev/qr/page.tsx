'use client';

import { Suspense } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'next/navigation';
import { QRCodeCanvas } from 'qrcode.react';
import { Clock3, GraduationCap, MapPin, ShieldCheck } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { Card } from '@/components/ui/card';
import { LoadingState } from '@/components/ui/states';

type QrSession = {
  valid: boolean;
  reason?: string;
  expiresAt?: string;
  session?: {
    course: { code: string; title: string };
    venue?: { name: string } | null;
    lecturerName?: string;
    scheduledEnd: string;
    status: string;
  };
};

function QrScreenContent() {
  const params = useSearchParams();
  const token = params.get('token') ?? '';
  const expiresAt = params.get('expires');
  const testLabEnabled = process.env.NODE_ENV !== 'production' && process.env.NEXT_PUBLIC_ENABLE_TEST_LAB === 'true';
  const enabled = testLabEnabled && Boolean(token);
  const query = useQuery({
    queryKey: ['public-test-qr', token],
    queryFn: () => apiFetch<QrSession>(`/qr/${encodeURIComponent(token)}/validate`, { tokenOverride: null }),
    enabled,
    retry: false,
  });
  const checkInUrl = typeof window !== 'undefined' && token ? `${window.location.origin}/check-in/${encodeURIComponent(token)}` : '';

  if (!testLabEnabled) return <main className="grid min-h-screen place-items-center p-5"><Card className="p-6 text-center"><h1 className="font-headline text-xl font-bold text-[#0F274A]">QR display unavailable</h1><p className="mt-2 text-sm text-slate-600">Development test QR screens are disabled in this build.</p></Card></main>;
  if (!token) return <main className="grid min-h-screen place-items-center p-5"><Card className="p-6 text-center"><h1 className="font-headline text-xl font-bold text-[#0F274A]">No test QR selected</h1><p className="mt-2 text-sm text-slate-600">Generate a test session QR from the administrator QR Test Lab.</p></Card></main>;
  if (query.isLoading) return <main className="grid min-h-screen place-items-center p-5"><LoadingState label="Validating test session…" /></main>;
  if (!query.data?.valid || !query.data.session) return <main className="grid min-h-screen place-items-center p-5"><Card className="p-8 text-center"><h1 className="font-headline text-2xl font-bold text-[#0F274A]">QR session unavailable</h1><p className="mt-2 text-sm text-slate-600">This QR token is invalid, expired or revoked. Generate a fresh one in QR Test Lab.</p></Card></main>;

  const session = query.data.session;
  return <main className="min-h-screen p-4 sm:p-8"><div className="mx-auto flex min-h-[calc(100vh-4rem)] max-w-4xl flex-col items-center justify-center">
    <div className="mb-6 flex items-center gap-3 text-white"><div className="rounded-2xl bg-[#0F274A] p-3 shadow-lg"><GraduationCap className="h-7 w-7" /></div><div><p className="font-headline text-xl font-bold text-[#0F274A]">CUG Attend</p><p className="text-sm text-slate-600">Student check-in · live QR session</p></div></div>
    <Card className="w-full overflow-hidden border-white/85 bg-white/80 shadow-[0_28px_80px_-38px_rgba(15,39,74,0.42)]">
      <div className="grid lg:grid-cols-[1fr_430px]">
        <section className="flex flex-col justify-center p-6 sm:p-10"><span className="mb-4 w-fit rounded-full bg-emerald-50 px-3 py-1 text-xs font-bold uppercase tracking-wide text-emerald-800">Session open</span><h1 className="font-headline text-3xl font-bold leading-tight text-[#0F274A] sm:text-4xl">{session.course.code}</h1><p className="mt-2 text-lg font-medium text-slate-700">{session.course.title}</p><dl className="mt-8 space-y-4 text-sm"><div className="flex items-center gap-3"><MapPin className="h-4 w-4 text-sky-800"/><span>{session.venue?.name ?? 'University venue'}</span></div><div className="flex items-center gap-3"><GraduationCap className="h-4 w-4 text-sky-800"/><span>{session.lecturerName ?? 'CUG Lecturer'}</span></div><div className="flex items-center gap-3"><Clock3 className="h-4 w-4 text-sky-800"/><span>QR valid until {expiresAt && !Number.isNaN(Date.parse(expiresAt)) ? new Date(expiresAt).toLocaleTimeString() : 'ten minutes after issue'}</span></div></dl><div className="mt-8 rounded-xl border border-sky-200 bg-sky-50/75 p-4 text-sm leading-6 text-sky-950"><ShieldCheck className="mr-2 inline h-4 w-4"/>Scan with your smartphone camera, then enter your university student ID to continue.</div></section>
        <section className="flex flex-col items-center justify-center border-t border-slate-200/80 bg-white/45 p-6 sm:p-10 lg:border-l lg:border-t-0"><div className="rounded-3xl border border-slate-200 bg-white p-4 shadow-[0_16px_44px_-30px_rgba(15,39,74,0.48)]"><QRCodeCanvas value={checkInUrl} size={340} level="H" includeMargin /></div><p className="mt-5 text-center text-sm font-semibold text-[#0F274A]">Point your phone camera at the code</p><p className="mt-1 break-all text-center text-[11px] text-slate-500">{checkInUrl}</p></section>
      </div>
    </Card>
    <p className="mt-5 max-w-xl text-center text-xs leading-relaxed text-slate-500">Use a reachable HTTPS address for smartphone WebAuthn. A desktop <code>localhost</code> URL resolves to the phone itself; it will not connect back to this computer.</p>
  </div></main>;
}

export default function TestQrDisplayPage() {
  return <Suspense fallback={<main className="grid min-h-screen place-items-center p-5"><LoadingState label="Opening QR display…" /></main>}><QrScreenContent /></Suspense>;
}
