'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, KeyRound } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { StudentMobileShell } from '@/components/layout/student-mobile-shell';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ErrorBanner } from '@/components/ui/states';

type ReasonOption = 'UPGRADED' | 'LOST_STOLEN' | 'DAMAGED';

export default function DeviceReplacementRequestPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const [reasonChoice, setReasonChoice] = useState<ReasonOption>('UPGRADED');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: async () => {
      const type = reasonChoice === 'LOST_STOLEN' ? 'LOST_COMPROMISED' : 'NORMAL';
      const label =
        reasonChoice === 'UPGRADED'
          ? 'Upgraded to a new phone'
          : reasonChoice === 'LOST_STOLEN'
            ? 'Previous phone lost or stolen'
            : 'Hardware or screen damaged';
      const fullReason = note.trim() ? `${label}: ${note.trim()}` : label;
      return apiFetch('/devices/replacement-requests', {
        method: 'POST',
        body: JSON.stringify({ type, reason: fullReason }),
      });
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['student-device'] });
      await queryClient.invalidateQueries({ queryKey: ['student-replacements'] });
      router.push('/student/device/status');
    },
    onError: (err) => {
      setError((err as Error).message);
    },
  });

  if (!user) {
    return (
      <StudentMobileShell title="Request Device Replacement" subtitle="Sign in required">
        <Card className="p-6 text-center space-y-4">
          <p className="text-[14px] text-[#44474E]">
            Sign in with your student account to submit a device replacement request.
          </p>
          <Link href="/login?next=/student/device/replace" className="block">
            <Button className="w-full">Sign In</Button>
          </Link>
        </Card>
      </StudentMobileShell>
    );
  }

  return (
    <StudentMobileShell
      title="Request device replacement"
      subtitle="ICT Directorate"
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
      <section className="flex flex-col gap-1.5">
        <h2 className="font-headline text-[24px] font-bold text-[#1B1B1E]">
          Request device replacement
        </h2>
        <p className="text-[14px] text-[#44474E]">
          For normal phone upgrades, your current device remains active until your new credential
          is registered after ICT approval. Lost/stolen devices are revoked immediately upon ICT
          approval.
        </p>
      </section>

      <div className="bg-[#F5F3F6] border border-[#C4C6CF] rounded-[12px] p-4 flex items-start gap-3">
        <KeyRound className="h-5 w-5 text-[#176B3A] shrink-0 mt-0.5" aria-hidden="true" />
        <div>
          <p className="text-[13px] font-semibold text-[#1B1B1E]">
            Temporary Registration Authorisation
          </p>
          <p className="text-[12px] text-[#44474E] mt-0.5">
            Once ICT approves, you will receive a single-use code/link to register your new
            smartphone passkey.
          </p>
        </div>
      </div>

      {error && <ErrorBanner title="Submission Failed" message={error} />}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          setError(null);
          mutation.mutate();
        }}
        className="flex flex-col gap-4"
      >
        <fieldset className="flex flex-col gap-2.5">
          <legend className="text-[12px] font-semibold text-[#1B1B1E] mb-1">
            Reason for replacement
          </legend>
          {[
            { id: 'UPGRADED' as const, label: 'Upgraded to a new phone' },
            { id: 'LOST_STOLEN' as const, label: 'Previous phone lost or stolen' },
            { id: 'DAMAGED' as const, label: 'Hardware or screen damaged' },
          ].map((opt) => (
            <label
              key={opt.id}
              className={`flex items-center gap-3 p-3.5 rounded-[12px] bg-white cursor-pointer ${
                reasonChoice === opt.id
                  ? 'border-2 border-[#176B3A]'
                  : 'border border-[#C4C6CF]'
              }`}
            >
              <input
                type="radio"
                name="reason"
                checked={reasonChoice === opt.id}
                onChange={() => setReasonChoice(opt.id)}
                className="text-[#176B3A] focus:ring-[#176B3A]"
              />
              <span className="text-[14px] text-[#1B1B1E]">{opt.label}</span>
            </label>
          ))}
        </fieldset>

        <label className="flex flex-col gap-1.5">
          <span className="text-[12px] font-semibold text-[#1B1B1E]">
            Note for ICT Staff (optional)
          </span>
          <textarea
            rows={2}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Briefly explain why you are switching devices..."
            className="w-full px-3.5 py-2.5 rounded-[8px] bg-white border border-[#C4C6CF] text-[14px]"
          />
        </label>

        <Button type="submit" size="lg" loading={mutation.isPending} className="w-full mt-2">
          Submit Replacement Request
        </Button>
      </form>
    </StudentMobileShell>
  );
}
