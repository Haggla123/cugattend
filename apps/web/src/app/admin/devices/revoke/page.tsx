'use client';

import { Suspense, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, ShieldAlert } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useIctOverview } from '@/lib/admin-hooks';
import { DashboardShell, getAdminNav } from '@/components/layout/dashboard-shell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { EmptyState, ErrorBanner, LoadingState, SuccessBanner } from '@/components/ui/states';

interface ActiveDeviceRow {
  id: string;
  deviceLabel?: string | null;
  platform?: string | null;
  activatedAt?: string | null;
  createdAt: string;
  student: { studentNumber: string; firstName: string; lastName: string };
}

function EmergencyRevokeInner() {
  const { user } = useAuth();
  const params = useSearchParams();
  const queryClient = useQueryClient();
  const overview = useIctOverview();

  const [selectedDeviceId, setSelectedDeviceId] = useState(params.get('deviceId') ?? '');
  const [reason, setReason] = useState('Device reported lost or stolen');
  const [customNote, setCustomNote] = useState('');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [doneMsg, setDoneMsg] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const query = useQuery({
    queryKey: ['admin-active-devices', user?.id],
    queryFn: () => apiFetch<ActiveDeviceRow[]>('/devices?status=ACTIVE&take=200'),
    enabled: Boolean(user),
  });

  const activeDevices = query.data ?? [];
  const effectiveDeviceId = selectedDeviceId || activeDevices[0]?.id || '';
  const selected = activeDevices.find((d) => d.id === effectiveDeviceId);

  const revokeMutation = useMutation({
    mutationFn: () => {
      const fullReason = customNote.trim() ? `${reason}: ${customNote.trim()}` : reason;
      return apiFetch(`/devices/${effectiveDeviceId}/emergency-revoke`, {
        method: 'POST',
        body: JSON.stringify({ reason: fullReason }),
      });
    },
    onSuccess: async () => {
      setConfirmOpen(false);
      setDoneMsg('Device and WebAuthn credential revoked immediately and logged to the Audit Trail.');
      setSelectedDeviceId('');
      setCustomNote('');
      await queryClient.invalidateQueries({ queryKey: ['admin-active-devices'] });
      await queryClient.invalidateQueries({ queryKey: ['admin-devices'] });
      await queryClient.invalidateQueries({ queryKey: ['ict-overview'] });
    },
    onError: (err) => setErrMsg((err as Error).message),
  });

  return (
    <DashboardShell
      portalLabel="ICT Directorate"
      allowedRoles={['ICT_ADMIN', 'ADMIN']}
      navItems={getAdminNav(overview.data?.kpis.pendingReplacementsCount ?? 0)}
      pageTitle="Emergency Device Revocation"
      pageSubtitle="Immediately invalidate a lost, stolen, or compromised student device"
    >
      <div className="flex flex-col gap-6 max-w-3xl">
        <div
          role="alert"
          className="flex items-start gap-3 p-4 rounded-[12px] bg-[#FFDAD6] text-[#410002]"
        >
          <AlertTriangle className="h-5 w-5 shrink-0 mt-0.5" aria-hidden="true" />
          <p className="text-[14px]">
            Revoking a device terminates its active WebAuthn passkey immediately and logs an
            irreversible security event in the ICT Audit Trail.
          </p>
        </div>

        {doneMsg && <SuccessBanner title="Device Revoked" message={doneMsg} />}
        {errMsg && <ErrorBanner message={errMsg} />}

        {query.isLoading ? (
          <LoadingState label="Loading active devices..." />
        ) : activeDevices.length === 0 ? (
          <EmptyState
            icon={<ShieldAlert className="h-6 w-6" />}
            title="No active devices to revoke"
            description="All student devices are currently inactive or revoked."
          />
        ) : (
          <Card className="p-6 rounded-[16px] space-y-5">
            <label className="flex flex-col gap-1.5">
              <span className="text-[12px] font-semibold">Select Active Student Device</span>
              <select
                value={effectiveDeviceId}
                onChange={(e) => setSelectedDeviceId(e.target.value)}
                className="w-full min-h-[44px] px-3.5 rounded-[8px] border border-[#C4C6CF] text-[14px]"
              >
                {activeDevices.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.student.studentNumber} · {d.student.firstName} {d.student.lastName} —{' '}
                    {d.deviceLabel ?? 'Registered Device'}
                  </option>
                ))}
              </select>
            </label>

            {selected && (
              <div className="flex items-center justify-between pb-4 border-b border-[#C4C6CF]">
                <div>
                  <p className="font-mono text-[12px] text-[#0F274A]">
                    {selected.student.studentNumber} · {selected.student.firstName}{' '}
                    {selected.student.lastName}
                  </p>
                  <h2 className="text-[18px] font-semibold text-[#1B1B1E] mt-0.5">
                    {selected.deviceLabel ?? `Primary Smartphone (${selected.student.firstName})`} ·
                    Registered{' '}
                    {new Date(selected.activatedAt ?? selected.createdAt).toLocaleDateString(
                      'en-GH',
                    )}
                  </h2>
                </div>
                <Badge variant="success">Currently Active</Badge>
              </div>
            )}

            <label className="flex flex-col gap-1.5">
              <span className="text-[12px] font-semibold">Revocation Reason</span>
              <select
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className="w-full min-h-[44px] px-3.5 rounded-[8px] border border-[#C4C6CF] text-[14px]"
              >
                <option value="Device reported lost or stolen">Device reported lost or stolen</option>
                <option value="Suspected proxy attendance / sharing">
                  Suspected proxy attendance / sharing
                </option>
                <option value="Rooted or tampered OS detected">Rooted or tampered OS detected</option>
              </select>
            </label>

            <label className="flex flex-col gap-1.5">
              <span className="text-[12px] font-semibold">Additional Incident Note (optional)</span>
              <input
                type="text"
                value={customNote}
                onChange={(e) => setCustomNote(e.target.value)}
                placeholder="Incident ticket or verification reference..."
                className="w-full min-h-[44px] px-3.5 rounded-[8px] border border-[#C4C6CF] text-[14px]"
              />
            </label>

            <footer className="flex items-center justify-end gap-3 pt-2">
              <Link href="/admin/devices">
                <Button variant="secondary">Cancel</Button>
              </Link>
              <Button
                variant="danger"
                disabled={!effectiveDeviceId}
                loading={revokeMutation.isPending}
                onClick={() => setConfirmOpen(true)}
              >
                Revoke Device Immediately
              </Button>
            </footer>
          </Card>
        )}
      </div>

      <ConfirmDialog
        open={confirmOpen}
        title="Confirm Emergency Device Revocation"
        description={
          selected
            ? `This will immediately revoke ${selected.student.firstName} ${selected.student.lastName} (${selected.student.studentNumber})'s active WebAuthn credential. They will require ICT support to register a replacement device.`
            : 'This will immediately revoke the selected device credential.'
        }
        confirmLabel="Yes, Revoke Device"
        variant="danger"
        loading={revokeMutation.isPending}
        onConfirm={() => revokeMutation.mutate()}
        onCancel={() => setConfirmOpen(false)}
      />
    </DashboardShell>
  );
}

export default function EmergencyRevokePage() {
  return (
    <Suspense fallback={<LoadingState label="Loading revocation console..." />}>
      <EmergencyRevokeInner />
    </Suspense>
  );
}
