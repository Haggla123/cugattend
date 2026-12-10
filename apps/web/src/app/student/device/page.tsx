'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeftRight,
  BadgeCheck,
  Info,
  KeyRound,
  LogIn,
  Smartphone,
} from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { StudentMobileShell } from '@/components/layout/student-mobile-shell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState, ErrorBanner, LoadingState } from '@/components/ui/states';

interface StudentMeResponse {
  id: string;
  studentNumber: string;
  firstName: string;
  lastName: string;
  devices: Array<{
    id: string;
    status: 'PENDING' | 'ACTIVE' | 'REVOKED' | 'REPLACED';
    deviceLabel?: string | null;
    platform?: string | null;
    backupState?: string | null;
    activatedAt?: string | null;
    createdAt: string;
    credential?: {
      credentialId: string;
      status: string;
      lastUsedAt?: string | null;
    } | null;
  }>;
  replacementRequests: Array<{
    id: string;
    status: string;
    type: string;
    createdAt: string;
  }>;
}

export default function StudentDevicePage() {
  const { user, loading: authLoading } = useAuth();

  const query = useQuery({
    queryKey: ['student-device', user?.id],
    queryFn: () => apiFetch<StudentMeResponse>('/students/me'),
    enabled: Boolean(user),
  });

  if (authLoading) {
    return (
      <StudentMobileShell title="Registered Device" subtitle="Loading...">
        <LoadingState label="Loading device details..." />
      </StudentMobileShell>
    );
  }

  if (!user) {
    return (
      <StudentMobileShell title="Registered Device" subtitle="Sign in required">
        <Card className="p-6 text-center space-y-4">
          <div className="mx-auto w-12 h-12 rounded-full bg-[#DDF1E3] text-[#176B3A] flex items-center justify-center">
            <LogIn className="h-6 w-6" />
          </div>
          <h2 className="font-headline text-[18px] font-semibold">
            Access your device details or enter your ICT registration code
          </h2>
          <p className="text-[13px] text-[#44474E]">
              Use your student ID and registered phone passkey to manage your device, or bind a
              new device with an ICT single-use authorisation code.
          </p>
          <div className="space-y-2">
            <Link href="/student/access?next=/student/device" className="block">
              <Button className="w-full">Continue with registered phone</Button>
            </Link>
            <Link href="/student/device/register" className="block">
              <Button variant="secondary" className="w-full">
                <KeyRound className="h-4 w-4" />
                Register Device with ICT Code
              </Button>
            </Link>
          </div>
        </Card>
      </StudentMobileShell>
    );
  }

  const activeDevice = query.data?.devices.find((d) => d.status === 'ACTIVE');
  const latestDevice = activeDevice ?? query.data?.devices[0];
  const openReplacement = query.data?.replacementRequests.find(
    (r) => r.status === 'PENDING' || r.status === 'APPROVED',
  );

  return (
    <StudentMobileShell
      title="Registered Device"
      subtitle={query.data?.studentNumber ?? user.studentNumber ?? 'Student'}
      rightSlot={
        latestDevice ? (
          <Badge variant={latestDevice.status === 'ACTIVE' ? 'success' : 'danger'}>
            <BadgeCheck className="h-3.5 w-3.5" />
            {latestDevice.status === 'ACTIVE' ? 'Active' : latestDevice.status}
          </Badge>
        ) : undefined
      }
    >
      {query.isLoading ? (
        <LoadingState label="Fetching device registration..." />
      ) : query.error ? (
        <ErrorBanner message={(query.error as Error).message} />
      ) : (
        <>
          {openReplacement && (
            <Card className="p-4 border-[#176B3A] bg-[#EFF7F0] flex items-center justify-between gap-3">
              <div>
                <p className="text-[13px] font-semibold text-[#176B3A]">
                  Replacement Request: {openReplacement.status}
                </p>
                <p className="text-[12px] text-[#44474E]">
                  {openReplacement.status === 'APPROVED'
                    ? 'ICT approved your request. Complete new passkey setup.'
                    : 'Awaiting ICT Directorate review.'}
                </p>
              </div>
              <Link href="/student/device/status">
                <Button size="sm">View Status</Button>
              </Link>
            </Card>
          )}

          {latestDevice ? (
            <Card className="p-5 rounded-[16px] flex flex-col gap-4">
              <div className="flex items-center gap-3.5 pb-3 border-b border-[#C4C6CF]">
                <div className="w-12 h-12 rounded-[10px] bg-[#DDF1E3] text-[#0C3B20] flex items-center justify-center shrink-0">
                  <Smartphone className="h-6 w-6" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <h2 className="text-[16px] font-semibold text-[#1B1B1E] truncate">
                    {latestDevice.deviceLabel ??
                      `Primary Smartphone (${query.data?.firstName ?? 'Student'})`}
                  </h2>
                  <p className="text-[12px] text-[#44474E]">
                    Registered WebAuthn Credential · {latestDevice.platform ?? 'Smartphone'}
                  </p>
                </div>
              </div>

              <div className="flex flex-col gap-3 text-[13px]">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-[#44474E]">Credential Status</span>
                  <span
                    className={`font-semibold ${
                      latestDevice.status === 'ACTIVE' ? 'text-[#15803D]' : 'text-[#BA1A1A]'
                    }`}
                  >
                    {latestDevice.status === 'ACTIVE' ? 'Active' : latestDevice.status}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-[#44474E]">Registration Date</span>
                  <span className="font-mono text-[12px] tabular-nums">
                    {new Date(latestDevice.activatedAt ?? latestDevice.createdAt).toLocaleDateString(
                      'en-GH',
                      { day: '2-digit', month: 'short', year: 'numeric' },
                    )}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-[#44474E]">Last Successful Auth</span>
                  <span className="font-mono text-[12px] tabular-nums">
                    {latestDevice.credential?.lastUsedAt
                      ? new Date(latestDevice.credential.lastUsedAt).toLocaleString('en-GH', {
                          day: '2-digit',
                          month: 'short',
                          hour: '2-digit',
                          minute: '2-digit',
                        })
                      : 'Not used yet'}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-[#44474E]">Backup State</span>
                  <span className="text-[12px] text-[#44474E]">
                    {latestDevice.backupState ?? 'Single-device (Not backed up)'}
                  </span>
                </div>
              </div>
            </Card>
          ) : (
            <EmptyState
              icon={<Smartphone className="h-6 w-6" />}
              title="No active device registered"
              description="Obtain a single-use registration code from the ICT Helpdesk to register your smartphone passkey."
              action={
                <Link href="/student/device/register">
                  <Button size="md">Register Device with Code</Button>
                </Link>
              }
            />
          )}

          {/* Policy Note */}
          <div className="flex items-start gap-3 p-4 rounded-[12px] bg-[#F5F3F6] border border-[#C4C6CF]">
            <Info className="h-5 w-5 text-[#176B3A] shrink-0 mt-0.5" aria-hidden="true" />
            <p className="text-[12px] text-[#44474E]">
              Initial policy allows one active primary device per student. Passkeys may be synced
              by your OS provider; replacing a lost, stolen, or upgraded smartphone requires ICT
              Directorate approval.
            </p>
          </div>

          {/* Actions */}
          <div className="flex flex-col gap-2.5 pt-1">
            {activeDevice && !openReplacement && (
              <Link href="/student/device/replace" className="block">
                <Button variant="secondary" size="lg" className="w-full">
                  <ArrowLeftRight className="h-4 w-4" />
                  Request Device Replacement
                </Button>
              </Link>
            )}
            <Link href="/student/device/register" className="block">
              <Button variant="ghost" size="md" className="w-full">
                <KeyRound className="h-4 w-4" />
                Enter ICT Registration Code
              </Button>
            </Link>
            <Link href="/student/device/status" className="block">
              <Button variant="ghost" size="md" className="w-full">
                View Replacement Request History
              </Button>
            </Link>
          </div>
        </>
      )}
    </StudentMobileShell>
  );
}
