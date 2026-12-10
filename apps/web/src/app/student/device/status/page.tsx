'use client';

import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  CheckCircle2,
  Circle,
  Clock,
  KeyRound,
  XCircle,
} from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { StudentMobileShell } from '@/components/layout/student-mobile-shell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState, ErrorBanner, LoadingState } from '@/components/ui/states';

interface ReplacementRequestItem {
  id: string;
  type: 'NORMAL' | 'LOST_COMPROMISED';
  reason: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'COMPLETED' | 'CANCELLED';
  reviewNote?: string | null;
  createdAt: string;
  reviewedAt?: string | null;
  completedAt?: string | null;
}

export default function ReplacementRequestStatusPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: ['student-replacements', user?.id],
    queryFn: () => apiFetch<ReplacementRequestItem[]>('/devices/replacement-requests'),
    enabled: Boolean(user),
  });

  const cancelMutation = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/devices/replacement-requests/${id}/cancel`, { method: 'POST' }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['student-replacements'] });
      await queryClient.invalidateQueries({ queryKey: ['student-device'] });
    },
  });

  const latest = query.data?.[0];

  return (
    <StudentMobileShell
      title="Replacement Status"
      subtitle={latest ? `TICKET ${latest.id.slice(0, 8).toUpperCase()}` : 'Device Replacement'}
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
      {!user ? (
        <Card className="p-6 text-center space-y-4">
          <p className="text-[14px] text-[#44474E]">
            Sign in to view your device replacement status.
          </p>
          <Link href="/login?next=/student/device/status" className="block">
            <Button className="w-full">Sign In</Button>
          </Link>
        </Card>
      ) : query.isLoading ? (
        <LoadingState label="Checking replacement request status..." />
      ) : query.error ? (
        <ErrorBanner message={(query.error as Error).message} />
      ) : !latest ? (
        <EmptyState
          icon={<KeyRound className="h-6 w-6" />}
          title="No replacement requests"
          description="You have not submitted any device replacement requests."
          action={
            <Link href="/student/device/replace">
              <Button>Request Device Replacement</Button>
            </Link>
          }
        />
      ) : (
        <div className="flex flex-col gap-5">
          <section className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between">
              <span className="font-mono text-[12px] text-[#0F274A] tabular-nums">
                TICKET {latest.id.slice(0, 8).toUpperCase()}
              </span>
              <Badge
                variant={
                  latest.status === 'COMPLETED' || latest.status === 'APPROVED'
                    ? 'success'
                    : latest.status === 'PENDING'
                      ? 'warning'
                      : 'danger'
                }
              >
                {latest.status === 'PENDING' ? 'Pending Review' : latest.status}
              </Badge>
            </div>
            <h2 className="font-headline text-[26px] font-bold leading-tight text-[#1B1B1E]">
              {latest.status === 'PENDING'
                ? 'Awaiting ICT approval'
                : latest.status === 'APPROVED'
                  ? 'Approved — Register New Device'
                  : latest.status === 'COMPLETED'
                    ? 'Replacement completed'
                    : latest.status === 'REJECTED'
                      ? 'Request rejected'
                      : 'Request cancelled'}
            </h2>
            <p className="text-[14px] text-[#44474E]">
              {latest.status === 'PENDING'
                ? 'Your device replacement request is in the ICT Directorate queue. Your current device remains active until the new credential is registered.'
                : latest.reviewNote || latest.reason}
            </p>
          </section>

          {/* 3-Step Timeline Card */}
          <Card className="p-5 rounded-[16px] flex flex-col gap-4">
            <div className="flex items-start gap-3">
              <CheckCircle2 className="h-5 w-5 text-[#15803D] shrink-0 mt-0.5" />
              <div>
                <p className="text-[14px] font-semibold text-[#1B1B1E]">Request Submitted</p>
                <p className="text-[12px] text-[#44474E] tabular-nums">
                  {new Date(latest.createdAt).toLocaleString('en-GH')} · {latest.reason}
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3 pt-3 border-t border-[#C4C6CF]">
              {latest.status === 'APPROVED' || latest.status === 'COMPLETED' ? (
                <CheckCircle2 className="h-5 w-5 text-[#15803D] shrink-0 mt-0.5" />
              ) : latest.status === 'REJECTED' || latest.status === 'CANCELLED' ? (
                <XCircle className="h-5 w-5 text-[#BA1A1A] shrink-0 mt-0.5" />
              ) : (
                <Clock className="h-5 w-5 text-[#B45309] shrink-0 mt-0.5" />
              )}
              <div>
                <p className="text-[14px] font-semibold text-[#1B1B1E]">
                  ICT Review &amp; Temporary Authorisation
                </p>
                <p className="text-[12px] text-[#44474E]">
                  {latest.status === 'APPROVED'
                    ? 'Approved! Use your ICT single-use authorisation code below to register.'
                    : 'Approving issues a temporary single-use registration link'}
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3 pt-3 border-t border-[#C4C6CF]">
              {latest.status === 'COMPLETED' ? (
                <CheckCircle2 className="h-5 w-5 text-[#15803D] shrink-0 mt-0.5" />
              ) : (
                <Circle className="h-5 w-5 text-[#74777F] shrink-0 mt-0.5" />
              )}
              <div>
                <p className="text-[14px] font-semibold text-[#1B1B1E]">
                  Register New Credential &amp; Revoke Old
                </p>
                <p className="text-[12px] text-[#44474E]">
                  New passkey activates first; previous device is then revoked transactionally.
                </p>
              </div>
            </div>
          </Card>

          {cancelMutation.error && (
            <ErrorBanner message={(cancelMutation.error as Error).message} />
          )}

          {latest.status === 'APPROVED' && (
            <Link href="/student/device/register" className="block">
              <Button size="lg" className="w-full">
                <KeyRound className="h-4 w-4" />
                Complete New Passkey Registration
              </Button>
            </Link>
          )}

          {latest.status === 'PENDING' && (
            <Button
              variant="secondary"
              size="lg"
              loading={cancelMutation.isPending}
              onClick={() => cancelMutation.mutate(latest.id)}
              className="w-full"
            >
              Cancel Replacement Request
            </Button>
          )}
        </div>
      )}
    </StudentMobileShell>
  );
}
