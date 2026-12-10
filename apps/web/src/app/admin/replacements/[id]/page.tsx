'use client';

import { Suspense, use, useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { QRCodeSVG } from 'qrcode.react';
import { ArrowLeft } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { useIctOverview } from '@/lib/admin-hooks';
import { useBrowserOrigin } from '@/lib/use-origin';
import { DashboardShell, getAdminNav } from '@/components/layout/dashboard-shell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ErrorBanner, LoadingState, SuccessBanner } from '@/components/ui/states';

interface ReplacementDetail {
  id: string;
  type: 'NORMAL' | 'LOST_COMPROMISED';
  reason: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'COMPLETED' | 'CANCELLED';
  createdAt: string;
  reviewNote?: string | null;
  student: { id: string; studentNumber: string; firstName: string; lastName: string };
  oldDevice?: {
    id: string;
    deviceLabel?: string | null;
    platform?: string | null;
    activatedAt?: string | null;
    credential?: { lastUsedAt?: string | null } | null;
  } | null;
}

interface ApprovalResult {
  authorization: {
    code: string;
    expiresAt: string;
    registrationPath: string;
  };
}

function ReplacementReviewInner({ id }: { id: string }) {
  const queryClient = useQueryClient();
  const overview = useIctOverview();
  const [note, setNote] = useState('');
  const [issuedAuth, setIssuedAuth] = useState<ApprovalResult['authorization'] | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const origin = useBrowserOrigin();

  const query = useQuery({
    queryKey: ['admin-replacement-detail', id],
    queryFn: async () => {
      const list = await apiFetch<ReplacementDetail[]>('/devices/replacement-requests');
      const found = list.find((r) => r.id === id);
      if (!found) throw new Error('Replacement request not found');
      return found;
    },
  });

  const approveMutation = useMutation({
    mutationFn: () =>
      apiFetch<ApprovalResult>(`/devices/replacement-requests/${id}/approve`, {
        method: 'POST',
        body: JSON.stringify({ note: note.trim() || undefined }),
      }),
    onSuccess: async (res) => {
      setIssuedAuth(res.authorization);
      await queryClient.invalidateQueries({ queryKey: ['admin-replacement-detail', id] });
      await queryClient.invalidateQueries({ queryKey: ['admin-replacements'] });
      await queryClient.invalidateQueries({ queryKey: ['ict-overview'] });
    },
    onError: (err) => setErrMsg((err as Error).message),
  });

  const rejectMutation = useMutation({
    mutationFn: () =>
      apiFetch(`/devices/replacement-requests/${id}/reject`, {
        method: 'POST',
        body: JSON.stringify({ note: note.trim() }),
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['admin-replacement-detail', id] });
      await queryClient.invalidateQueries({ queryKey: ['admin-replacements'] });
      await queryClient.invalidateQueries({ queryKey: ['ict-overview'] });
    },
    onError: (err) => setErrMsg((err as Error).message),
  });

  const req = query.data;

  return (
    <DashboardShell
      portalLabel="ICT Directorate"
      allowedRoles={['ICT_ADMIN', 'ADMIN']}
      navItems={getAdminNav(overview.data?.kpis.pendingReplacementsCount ?? 0)}
      pageTitle={req ? `Review Request ${req.id.slice(0, 8).toUpperCase()}` : 'Review Request'}
      pageSubtitle={
        req
          ? `${req.student.firstName} ${req.student.lastName} (${req.student.studentNumber}) · Submitted ${new Date(req.createdAt).toLocaleString('en-GH')}`
          : 'Loading request...'
      }
      headerActions={
        <div className="flex items-center gap-3">
          {req && (
            <Badge
              variant={
                req.status === 'PENDING'
                  ? 'warning'
                  : req.status === 'APPROVED' || req.status === 'COMPLETED'
                    ? 'success'
                    : 'danger'
              }
            >
              {req.status}
            </Badge>
          )}
          <Link href="/admin/replacements">
            <Button variant="secondary">
              <ArrowLeft className="h-4 w-4" />
              Back to Requests
            </Button>
          </Link>
        </div>
      }
    >
      {query.isLoading ? (
        <LoadingState label="Loading replacement details..." />
      ) : query.error ? (
        <ErrorBanner message={(query.error as Error).message} />
      ) : (
        req && (
          <div className="flex flex-col gap-6 max-w-5xl">
            {errMsg && <ErrorBanner message={errMsg} />}
            {issuedAuth && (
              <Card className="p-6 border-2 border-[#15803D] bg-[#DCFCE7]/30 flex flex-col sm:flex-row items-center justify-between gap-6">
                <div className="space-y-2">
                  <SuccessBanner
                    title="Replacement Approved & Single-Use Code Issued"
                    message={`Share code ${issuedAuth.code} (or QR link) with the student. Expires ${new Date(issuedAuth.expiresAt).toLocaleTimeString('en-GH')}.`}
                  />
                  <Link
                    href={issuedAuth.registrationPath}
                    className="inline-block text-[13px] font-semibold text-[#0F274A] hover:underline"
                  >
                    Open Student Registration URL: {issuedAuth.registrationPath} →
                  </Link>
                </div>
                <div className="p-3 bg-white rounded-[12px] border border-[#C4C6CF]">
                  <QRCodeSVG
                    value={`${origin}${issuedAuth.registrationPath}`}
                    size={128}
                    fgColor="#0F274A"
                  />
                </div>
              </Card>
            )}

            {/* Side-by-side Device Comparison */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <Card className="p-6 space-y-3">
                <span className="text-[11px] font-semibold uppercase text-[#44474E]">
                  Current Device (
                  {req.type === 'LOST_COMPROMISED'
                    ? 'Revoked Immediately on Approval'
                    : 'Active Until New Registration'}
                  )
                </span>
                <h2 className="text-[18px] font-semibold text-[#1B1B1E]">
                  {req.oldDevice?.deviceLabel ?? `Primary Smartphone (${req.student.firstName})`}
                </h2>
                <p className="font-mono text-[12px] text-[#44474E]">
                  {req.oldDevice?.activatedAt
                    ? `Registered ${new Date(req.oldDevice.activatedAt).toLocaleDateString('en-GH')}`
                    : 'No previous registration date'}
                </p>
                <p className="text-[13px] text-[#44474E]">Reason: {req.reason}</p>
              </Card>

              <Card className="p-6 border-2 border-[#0F274A] space-y-3">
                <span className="text-[11px] font-semibold uppercase text-[#0F274A]">
                  Temporary Registration Authorisation
                </span>
                <h2 className="text-[18px] font-semibold text-[#1B1B1E]">
                  Single-Use Passkey Registration
                </h2>
                <p className="font-mono text-[12px] text-[#0F274A]">
                  Student creates new WebAuthn credential on smartphone
                </p>
                <p className="text-[13px] text-[#15803D]">
                  {req.type === 'NORMAL'
                    ? 'Old credential stays active until new registration succeeds'
                    : 'Lost/compromised mode: old credential is revoked immediately upon approval'}
                </p>
              </Card>
            </div>

            {req.status === 'PENDING' && (
              <Card className="p-6 space-y-4">
                <label className="flex flex-col gap-1.5">
                  <span className="text-[12px] font-semibold">
                    ICT Review Note (required if rejecting)
                  </span>
                  <textarea
                    rows={2}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="Optional approval note or reason for rejection..."
                    className="w-full px-3.5 py-2.5 rounded-[8px] border border-[#C4C6CF] text-[14px]"
                  />
                </label>

                <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
                  <Button
                    variant="outline"
                    disabled={!note.trim()}
                    loading={rejectMutation.isPending}
                    onClick={() => rejectMutation.mutate()}
                  >
                    Reject Request
                  </Button>
                  <Button
                    loading={approveMutation.isPending}
                    onClick={() => approveMutation.mutate()}
                  >
                    Approve &amp; Issue Registration Link
                  </Button>
                </div>
              </Card>
            )}
          </div>
        )
      )}
    </DashboardShell>
  );
}

function ReplacementReviewResolver({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  return <ReplacementReviewInner id={id} />;
}

export default function ReplacementReviewPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense fallback={<LoadingState label="Loading request..." />}>
      <ReplacementReviewResolver params={params} />
    </Suspense>
  );
}
