'use client';

import { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { apiFetch } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';

type Mode = 'activate' | 'reset' | 'forgot';
type Validation = { valid: boolean; message?: string; maskedEmail?: string; fullName?: string; roleName?: string };

function Flow({ mode }: { mode: Mode }) {
  const params = useSearchParams();
  const router = useRouter();
  const token = params.get('token') ?? '';
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [validation, setValidation] = useState<Validation | null>(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!token || mode === 'forgot') return;
    const endpoint = mode === 'activate' ? '/auth/invitations/validate' : '/auth/password-reset/validate';
    apiFetch<Validation>(`${endpoint}?token=${encodeURIComponent(token)}`, { tokenOverride: null }).then(setValidation).catch((e) => setValidation({ valid: false, message: (e as Error).message }));
  }, [token, mode]);

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError('');
    try {
      if (mode === 'forgot') {
        const result = await apiFetch<{ message: string }>('/auth/forgot-password', { method: 'POST', tokenOverride: null, body: JSON.stringify({ email }) });
        setMessage(result.message);
      } else {
        const endpoint = mode === 'activate' ? '/auth/invitations/accept' : '/auth/reset-password';
        const result = await apiFetch<{ message: string }>(endpoint, { method: 'POST', tokenOverride: null, body: JSON.stringify({ token, password }) });
        setMessage(result.message);
        window.setTimeout(() => router.replace('/login'), 1800);
      }
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  const title = mode === 'activate' ? 'Activate staff account' : mode === 'reset' ? 'Reset password' : 'Forgot password';
  return <main className="min-h-screen bg-[#F3F5F9] px-4 py-12"><div className="mx-auto max-w-lg"><div className="mb-5 border-l-4 border-[#B6191A] pl-4"><p className="text-xs font-semibold tracking-wide text-[#B6191A]">CATHOLIC UNIVERSITY OF GHANA</p><h1 className="mt-1 text-2xl font-semibold text-[#0F274A]">{title}</h1></div><Card className="p-6 sm:p-8"><p className="mb-5 text-sm text-[#475569]">{mode === 'activate' ? 'Set a password to complete activation of your institutional staff account.' : mode === 'reset' ? 'Choose a new password for your staff account.' : 'Enter your registered institutional email. If an account matches, reset instructions will be processed.'}</p>{validation && mode !== 'forgot' && <div className={`mb-4 border px-3 py-2 text-sm ${validation.valid ? 'border-[#BBE3C4] bg-[#F0FAF2] text-[#166534]' : 'border-[#FECACA] bg-[#FEF2F2] text-[#991B1B]'}`}>{validation.valid ? `Link verified${validation.maskedEmail ? ` for ${validation.maskedEmail}` : ''}${validation.roleName ? ` · ${validation.roleName}` : ''}` : validation.message}</div>}{error && <div role="alert" className="mb-4 border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-sm text-[#991B1B]">{error}</div>}{message ? <div className="border border-[#BBE3C4] bg-[#F0FAF2] p-4 text-sm text-[#166534]">{message}</div> : (mode === 'forgot' || validation?.valid) && <form onSubmit={submit} className="space-y-4">{mode === 'forgot' ? <label className="grid gap-1 text-sm font-medium">Institutional email<input required type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className="h-11 border border-[#CBD5E1] px-3"/></label> : <label className="grid gap-1 text-sm font-medium">New password<input required minLength={8} type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} className="h-11 border border-[#CBD5E1] px-3"/><span className="text-xs font-normal text-[#64748B]">At least 8 characters, including uppercase, lowercase and a number.</span></label>}<Button type="submit" loading={busy}>{mode === 'activate' ? 'Set password & activate' : mode === 'reset' ? 'Update password' : 'Send reset instructions'}</Button></form>}<a href="/login" className="mt-5 inline-block text-sm font-semibold text-[#0F274A] hover:underline">Return to sign in</a></Card></div></main>;
}

export function AccountLinkFlow({ mode }: { mode: Mode }) {
  return <Suspense fallback={<main className="min-h-screen bg-[#F3F5F9] p-8 text-center text-sm text-[#64748B]">Loading secure account link…</main>}><Flow mode={mode}/></Suspense>;
}
