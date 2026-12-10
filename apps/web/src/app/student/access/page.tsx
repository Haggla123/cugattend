'use client';

import { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { ArrowRight, Fingerprint, ShieldCheck } from 'lucide-react';
import type { PublicKeyCredentialRequestOptionsJSON } from '@simplewebauthn/browser';
import { StudentMobileShell } from '@/components/layout/student-mobile-shell';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ErrorBanner } from '@/components/ui/states';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { performPasskeyAuthentication } from '@/lib/webauthn';

export default function StudentAccessPage() {
  return (
    <Suspense fallback={<StudentMobileShell title="Student attendance access" subtitle="Loading secure access…"><div className="min-h-24" /></StudentMobileShell>}>
      <StudentAccessForm />
    </Suspense>
  );
}

function StudentAccessForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, loading, setSessionToken } = useAuth();
  const requestedNext = searchParams.get('next');
  const destination = requestedNext && /^\/student\/(history|device(?:\/status)?)$/.test(requestedNext)
    ? requestedNext
    : '/student/history';
  const [studentNumber, setStudentNumber] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!loading && user?.role === 'STUDENT') router.replace(destination);
  }, [destination, loading, router, user]);

  async function authenticate(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const normalizedStudentNumber = studentNumber.trim().toUpperCase();
      const options = await apiFetch<PublicKeyCredentialRequestOptionsJSON>(
        '/student-access/webauthn/options',
        {
          method: 'POST',
          tokenOverride: null,
          body: JSON.stringify({ studentNumber: normalizedStudentNumber }),
        },
      );
      const response = await performPasskeyAuthentication(options);
      const result = await apiFetch<{ accessToken: string }>(
        '/student-access/webauthn/verify',
        {
          method: 'POST',
          tokenOverride: null,
          body: JSON.stringify({ studentNumber: normalizedStudentNumber, response }),
        },
      );
      await setSessionToken(result.accessToken);
      router.replace(destination);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <StudentMobileShell title="Student attendance access" subtitle="Registered phone required">
      <section className="space-y-2 py-2">
        <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#A87500]">
          Secure access
        </p>
        <h2 className="font-headline text-[26px] font-bold leading-tight text-[#176B3A]">
          View your attendance
        </h2>
        <p className="text-[14px] leading-6 text-[#475569]">
          Enter your student ID, then approve the passkey prompt on your registered phone.
          No university email or password is needed.
        </p>
      </section>

      <Card className="border-white/80 bg-white/70 p-5 shadow-[0_24px_65px_-38px_rgba(12,59,32,0.32)] backdrop-blur-2xl">
        {error && <ErrorBanner title="Could not verify this phone" message={error} />}
        <form onSubmit={authenticate} className="space-y-4">
          <label className="flex flex-col gap-1.5">
            <span className="text-[12px] font-semibold text-[#0F172A]">University Student ID</span>
            <input
              required
              autoComplete="username"
              value={studentNumber}
              onChange={(e) => setStudentNumber(e.target.value)}
              placeholder="e.g. CUG/23/0418"
              className="h-12 rounded-xl border border-[#CBD5E1] bg-white px-3.5 font-mono text-[15px] uppercase text-[#0F172A] focus:border-[#176B3A] focus:outline-none focus:ring-2 focus:ring-[#176B3A]/15"
            />
          </label>
          <Button type="submit" size="lg" loading={busy} className="w-full">
            <Fingerprint className="h-5 w-5" />
            Verify with registered phone
            <ArrowRight className="h-4 w-4" />
          </Button>
        </form>
      </Card>

      <Card className="flex items-start gap-3 border-white/80 bg-white/45 p-4 text-[13px] leading-5 text-[#475569] backdrop-blur-xl">
        <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[#176B3A]" />
        <p>
          Attendance details appear only after your registered passkey is verified. If your phone
          was replaced or revoked, contact the ICT Directorate for recovery.
        </p>
      </Card>
    </StudentMobileShell>
  );
}
