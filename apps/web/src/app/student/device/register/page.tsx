'use client';

import { Suspense, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import type { PublicKeyCredentialCreationOptionsJSON } from '@simplewebauthn/browser';
import { ArrowLeft, CheckCircle2, Fingerprint, KeyRound, Smartphone } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { detectSmartphonePlatform, performPasskeyRegistration } from '@/lib/webauthn';
import { StudentMobileShell } from '@/components/layout/student-mobile-shell';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ErrorBanner, LoadingState, SuccessBanner } from '@/components/ui/states';

function RegisterDeviceContent() {
  const router = useRouter();
  const params = useSearchParams();
  const { user } = useAuth();

  const [studentNumber, setStudentNumber] = useState(
    params.get('student') ?? user?.studentNumber ?? '',
  );
  const [authCode, setAuthCode] = useState(params.get('code') ?? '');
  const [deviceLabel, setDeviceLabel] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{
    deviceLabel: string;
    backupState: string;
    replacementCompleted: boolean;
  } | null>(null);

  async function handleRegister(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const platform = detectSmartphonePlatform();
      const cleanedCode = authCode.trim().toUpperCase();
      const cleanedStudent = studentNumber.trim().toUpperCase();

      const options = user
        ? await apiFetch<PublicKeyCredentialCreationOptionsJSON>('/webauthn/register/options', {
            method: 'POST',
            body: JSON.stringify({ authorizationCode: cleanedCode, platform }),
          })
        : await apiFetch<PublicKeyCredentialCreationOptionsJSON>(
            '/webauthn/register/by-code/options',
            {
              method: 'POST',
              tokenOverride: null,
              body: JSON.stringify({
                studentNumber: cleanedStudent,
                authorizationCode: cleanedCode,
                platform,
              }),
            },
          );

      const response = await performPasskeyRegistration(options);

      const verified = user
        ? await apiFetch<{
            deviceLabel: string;
            backupState: string;
            replacementCompleted: boolean;
          }>('/webauthn/register/verify', {
            method: 'POST',
            body: JSON.stringify({
              response,
              platform,
              deviceLabel: deviceLabel.trim() || undefined,
              userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : undefined,
            }),
          })
        : await apiFetch<{
            deviceLabel: string;
            backupState: string;
            replacementCompleted: boolean;
          }>('/webauthn/register/by-code/verify', {
            method: 'POST',
            tokenOverride: null,
            body: JSON.stringify({
              studentNumber: cleanedStudent,
              response,
              platform,
              deviceLabel: deviceLabel.trim() || undefined,
              userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : undefined,
            }),
          });

      setResult(verified);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <StudentMobileShell
      title="Register Smartphone Passkey"
      subtitle="Single-Use ICT Authorisation"
      rightSlot={
        <Link
          href="/student/device"
          aria-label="Back to Device Info"
          className="inline-flex h-9 w-9 items-center justify-center rounded-full hover:bg-[#F5F3F6]"
        >
          <ArrowLeft className="h-5 w-5" />
        </Link>
      }
    >
      {result ? (
        <div className="space-y-4">
          <SuccessBanner
            title="Device Passkey Registered"
            message={
              result.replacementCompleted
                ? 'Your new smartphone passkey is active and your previous device credential has been revoked.'
                : 'Your smartphone passkey is now bound and active for attendance check-in.'
            }
          />
          <Card className="p-5 space-y-3 text-[13px]">
            <div className="flex justify-between">
              <span className="font-semibold text-[#44474E]">Device Label</span>
              <span>{result.deviceLabel}</span>
            </div>
            <div className="flex justify-between">
              <span className="font-semibold text-[#44474E]">Backup State</span>
              <span>{result.backupState}</span>
            </div>
          </Card>
          <Button size="lg" onClick={() => router.push('/student/device')} className="w-full">
            <CheckCircle2 className="h-4 w-4" />
            Return to My Device
          </Button>
        </div>
      ) : (
        <form onSubmit={handleRegister} className="space-y-4">
          <div className="flex items-center gap-3 p-4 rounded-[12px] bg-[#DDF1E3]/50 border border-[#C4C6CF]">
            <Smartphone className="h-6 w-6 text-[#176B3A] shrink-0" />
            <p className="text-[13px] text-[#0C3B20]">
              Enter the single-use authorisation code issued by ICT Directorate to bind this
              smartphone passkey.
            </p>
          </div>

          {error && <ErrorBanner title="Registration Failed" message={error} />}

          <Card className="p-5 space-y-4">
            {!user && (
              <label className="flex flex-col gap-1.5">
                <span className="text-[12px] font-semibold text-[#1B1B1E]">
                  Student Index Number
                </span>
                <input
                  type="text"
                  required
                  value={studentNumber}
                  onChange={(e) => setStudentNumber(e.target.value)}
                  placeholder="CUG/23/0418"
                  className="w-full min-h-[46px] px-3.5 rounded-[8px] border border-[#C4C6CF] font-mono text-[14px]"
                />
              </label>
            )}

            <label className="flex flex-col gap-1.5">
              <span className="text-[12px] font-semibold text-[#1B1B1E]">
                ICT Single-Use Authorisation Code
              </span>
              <div className="relative flex items-center">
                <KeyRound className="h-4 w-4 text-[#44474E] absolute left-3.5" />
                <input
                  type="text"
                  required
                  value={authCode}
                  onChange={(e) => setAuthCode(e.target.value)}
                  placeholder="XXXX-XXXX"
                  className="w-full min-h-[46px] pl-10 pr-3.5 rounded-[8px] border border-[#C4C6CF] font-mono text-[14px] uppercase"
                />
              </div>
            </label>

            <label className="flex flex-col gap-1.5">
              <span className="text-[12px] font-semibold text-[#1B1B1E]">
                Device Label (optional)
              </span>
              <input
                type="text"
                value={deviceLabel}
                onChange={(e) => setDeviceLabel(e.target.value)}
                placeholder="e.g. Primary Smartphone (Samsung)"
                className="w-full min-h-[46px] px-3.5 rounded-[8px] border border-[#C4C6CF] text-[14px]"
              />
            </label>
          </Card>

          <Button type="submit" size="lg" loading={busy} className="w-full">
            <Fingerprint className="h-5 w-5" />
            Create Passkey on This Device
          </Button>
        </form>
      )}
    </StudentMobileShell>
  );
}

export default function StudentDeviceRegisterPage() {
  return (
    <Suspense
      fallback={
        <StudentMobileShell title="Register Smartphone Passkey">
          <LoadingState label="Loading registration..." />
        </StudentMobileShell>
      }
    >
      <RegisterDeviceContent />
    </Suspense>
  );
}
