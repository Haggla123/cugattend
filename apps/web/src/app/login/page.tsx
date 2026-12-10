'use client';

import { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { ArrowRight, Eye, EyeOff, GraduationCap, ShieldCheck } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ErrorBanner, LoadingState } from '@/components/ui/states';

function resolveStaffDestination(role: string, nextUrl: string | null): string {
  const defaultDest =
    role === 'LECTURER'
      ? '/lecturer'
      : role === 'ICT_ADMIN' || role === 'ADMIN'
        ? '/admin'
        : '/login';

  if (!nextUrl || !nextUrl.startsWith('/')) return defaultDest;
  if (role === 'LECTURER' && nextUrl.startsWith('/lecturer')) return nextUrl;
  if ((role === 'ICT_ADMIN' || role === 'ADMIN') && nextUrl.startsWith('/admin')) {
    return nextUrl;
  }
  return defaultDest;
}

function LoginContent() {
  const router = useRouter();
  const params = useSearchParams();
  const { user, loading, login } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const nextUrl = params.get('next');

  useEffect(() => {
    if (loading || !user) return;
    if (user.role === 'LECTURER' || user.role === 'ICT_ADMIN' || user.role === 'ADMIN') {
      router.replace(resolveStaffDestination(user.role, nextUrl));
    }
  }, [loading, user, nextUrl, router]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const signedIn = await login(email.trim(), password);
      if (
        signedIn.role !== 'LECTURER' &&
        signedIn.role !== 'ICT_ADMIN' &&
        signedIn.role !== 'ADMIN'
      ) {
        setError(
          'This portal is restricted to Lecturers and ICT Administrators. Students check in directly by scanning the classroom QR code.',
        );
        return;
      }
      router.replace(resolveStaffDestination(signedIn.role, nextUrl));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  }

  if (
    loading ||
    (user && (user.role === 'LECTURER' || user.role === 'ICT_ADMIN' || user.role === 'ADMIN'))
  ) {
    return (
      <div className="min-h-screen bg-[#F3F5F9] flex items-center justify-center p-6">
        <div className="w-full max-w-sm">
          <LoadingState label="Checking institutional session..." />
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-transparent">
      <div className="h-1.5 w-full bg-[#B6191A]" />
      <div className="flex-1 flex items-center justify-center p-4 py-8 sm:p-8">
        <div className="grid w-full max-w-5xl overflow-hidden rounded-[28px] border border-white/80 bg-white/50 shadow-[0_32px_90px_-42px_rgba(15,39,74,0.42)] backdrop-blur-2xl lg:min-h-[610px] lg:grid-cols-2">
          <section className="relative isolate hidden overflow-hidden bg-[#0F274A] p-10 text-white lg:flex lg:flex-col lg:justify-between xl:p-14">
            <div className="absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_15%_15%,rgba(125,211,252,0.24),transparent_45%),linear-gradient(145deg,#153b70,#0b1d38_78%)]" />
            <div aria-hidden="true" className="absolute -right-32 top-12 -z-10 h-[34rem] w-[34rem] rounded-full border border-white/10 bg-white/[0.06] shadow-[inset_0_0_80px_rgba(255,255,255,0.06)]" />
            <div aria-hidden="true" className="absolute -bottom-44 -left-28 -z-10 h-[25rem] w-[25rem] rounded-full bg-sky-300/[0.10] blur-[1px]" />
            <div className="flex items-center gap-3">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white/12 text-white ring-1 ring-white/20 backdrop-blur"><GraduationCap className="h-7 w-7" /></div>
              <div><p className="font-headline text-lg font-bold">CUG Attend</p><p className="text-xs text-sky-100/80">Catholic University of Ghana</p></div>
            </div>
            <div className="max-w-md py-10">
              <p className="text-xs font-bold tracking-[0.2em] text-sky-200">STAFF PORTAL</p>
              <h2 className="mt-5 font-headline text-4xl font-bold leading-tight xl:text-[2.8rem]">Attendance management, with confidence.</h2>
              <p className="mt-5 max-w-sm text-sm leading-7 text-blue-100/80">A secure workspace for lecturers and ICT administrators to manage sessions, verify check-ins and support the university community.</p>
            </div>
            <div className="flex items-center gap-2 border-t border-white/15 pt-5 text-xs text-blue-100/80"><ShieldCheck className="h-4 w-4 text-emerald-300"/>Institutional access protected by role-based permissions</div>
          </section>

          <section className="flex flex-col justify-center px-5 py-8 sm:px-10 lg:px-12 xl:px-16">
            <div className="mb-7 flex items-center gap-3 lg:hidden">
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#0F274A] text-white shadow-lg shadow-blue-950/15"><GraduationCap className="h-6 w-6" /></div>
              <div><p className="font-headline font-bold text-[#0F274A]">CUG Attend</p><p className="text-xs text-slate-500">Staff portal</p></div>
            </div>
            <div className="mb-7 space-y-2">
              <p className="text-xs font-bold tracking-[0.16em] text-[#B6191A]">WELCOME BACK</p>
              <h1 className="font-headline text-3xl font-bold tracking-tight text-[#0F274A]">Sign in</h1>
              <p className="text-sm leading-6 text-slate-600">Authorized access for Lecturers and ICT Directorate Administrators.</p>
            </div>
          <Card className="space-y-5 border-white/80 bg-white/65 p-5 shadow-[0_18px_55px_-42px_rgba(15,39,74,0.45)] sm:p-7">
            {error && <ErrorBanner title="Authentication Failed" message={error} />}

            <form onSubmit={handleSubmit} className="space-y-4">
              <label className="flex flex-col gap-1.5">
                <span className="text-[12px] font-semibold text-[#0F172A]">
                  Institutional email or staff ID
                </span>
                <div className="relative flex items-center">
                  <input
                    type="text"
                    required
                    autoComplete="username"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@cug.edu.gh or staff ID"
                    className="w-full h-11 rounded-[8px] border border-[#CBD5E1] bg-white px-3.5 text-[14px] text-[#0F172A] focus:border-[#0F274A] focus:outline-none focus:ring-2 focus:ring-[#0F274A]/15"
                  />
                </div>
              </label>

              <label className="flex flex-col gap-1.5">
                <span className="text-[12px] font-semibold text-[#0F172A]">
                  Password
                </span>
                <div className="relative flex items-center">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your password"
                    className="w-full h-11 rounded-[8px] border border-[#CBD5E1] bg-white px-3.5 pr-11 text-[14px] text-[#0F172A] focus:border-[#0F274A] focus:outline-none focus:ring-2 focus:ring-[#0F274A]/15"
                  />
                  <button type="button" onClick={() => setShowPassword(!showPassword)} aria-label={showPassword ? 'Hide password' : 'Show password'} className="absolute right-3 text-[#64748B]">
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </label>

              <div className="text-right text-[13px]">
                <a href="/forgot-password" className="font-semibold text-[#0F274A] hover:underline">Forgot password?</a>
              </div>

              <Button type="submit" size="lg" loading={submitting} className="w-full">
                Sign In to Portal
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Button>
            </form>

            <div className="flex items-start gap-2.5 rounded-[10px] bg-[#EFF6FF] border border-[#BFDBFE] p-3 text-[12px] text-[#1E3A8A]">
              <ShieldCheck className="h-4 w-4 shrink-0 mt-0.5 text-[#1D4ED8]" aria-hidden="true" />
              <span>
                Students do not sign in here. Scan your lecturer&apos;s active classroom QR code
                directly with your smartphone camera.
              </span>
            </div>
          </Card>
          </section>
        </div>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#F3F5F9] flex items-center justify-center p-6">
          <div className="w-full max-w-sm">
            <LoadingState label="Loading login..." />
          </div>
        </div>
      }
    >
      <LoginContent />
    </Suspense>
  );
}
