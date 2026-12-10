'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Eye, ShieldCheck, X } from 'lucide-react';
import { apiFetch, apiFetchSelfieDataUrl } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useLecturerOverview } from '@/lib/lecturer-hooks';
import { DashboardShell, getLecturerNav } from '@/components/layout/dashboard-shell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState, ErrorBanner, LoadingState } from '@/components/ui/states';

interface PendingCaseItem {
  id: string;
  sessionId: string;
  student: { id: string; studentNumber: string; firstName: string; lastName: string } | null;
  course: { id: string; code: string; title: string };
  venue?: { id: string; name: string; geoRadiusMeters?: number | null } | null;
  createdAt: string;
  locationDistanceMeters?: number | null;
  accuracyMeters?: number | null;
  locationVerified: boolean;
  passkeyVerified: boolean;
  hasSelfie: boolean;
  reviewNote?: string | null;
}

export default function PendingVerificationCasesPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const overview = useLecturerOverview();
  const [rejectTarget, setRejectTarget] = useState<PendingCaseItem | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [selfieModalUrl, setSelfieModalUrl] = useState<string | null>(null);
  const [selfieLoadingId, setSelfieLoadingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const query = useQuery({
    queryKey: ['pending-cases', user?.id],
    queryFn: () => apiFetch<PendingCaseItem[]>('/attendance/pending-cases'),
    enabled: Boolean(user),
  });

  const approveMutation = useMutation({
    mutationFn: (attemptId: string) =>
      apiFetch(`/attendance/attempts/${attemptId}/approve`, {
        method: 'POST',
        body: JSON.stringify({ note: 'Approved by lecturer after evidence review' }),
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['pending-cases'] });
      await queryClient.invalidateQueries({ queryKey: ['lecturer-overview'] });
    },
    onError: (err) => setActionError((err as Error).message),
  });

  const rejectMutation = useMutation({
    mutationFn: ({ id, note }: { id: string; note: string }) =>
      apiFetch(`/attendance/attempts/${id}/reject`, {
        method: 'POST',
        body: JSON.stringify({ note }),
      }),
    onSuccess: async () => {
      setRejectTarget(null);
      setRejectReason('');
      await queryClient.invalidateQueries({ queryKey: ['pending-cases'] });
      await queryClient.invalidateQueries({ queryKey: ['lecturer-overview'] });
    },
    onError: (err) => setActionError((err as Error).message),
  });

  const approveAllMutation = useMutation({
    mutationFn: async () => {
      const sessionIds = [...new Set((query.data ?? []).map((c) => c.sessionId))];
      for (const sid of sessionIds) {
        await apiFetch(`/sessions/${sid}/approve-valid`, { method: 'POST' });
      }
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['pending-cases'] });
      await queryClient.invalidateQueries({ queryKey: ['lecturer-overview'] });
    },
    onError: (err) => setActionError((err as Error).message),
  });

  async function openSelfie(attemptId: string) {
    setActionError(null);
    setSelfieLoadingId(attemptId);
    try {
      const url = await apiFetchSelfieDataUrl(attemptId);
      setSelfieModalUrl(url);
    } catch (err) {
      setActionError((err as Error).message);
    } finally {
      setSelfieLoadingId(null);
    }
  }

  const cases = query.data ?? [];

  return (
    <DashboardShell
      portalLabel="Lecturer Portal"
      allowedRoles={['LECTURER', 'ICT_ADMIN', 'ADMIN']}
      navItems={getLecturerNav(cases.length, overview.data?.activeSessions[0]?.id)}
      pageTitle="Pending Verification Cases"
      pageSubtitle={`${cases.length} flagged check-in${cases.length === 1 ? '' : 's'} requiring lecturer review`}
      headerActions={
        cases.length > 0 && (
          <Button
            variant="secondary"
            loading={approveAllMutation.isPending}
            onClick={() => approveAllMutation.mutate()}
          >
            Approve All Valid
          </Button>
        )
      }
    >
      {actionError && <ErrorBanner message={actionError} />}

      {query.isLoading ? (
        <LoadingState label="Loading pending verification queue..." />
      ) : query.error ? (
        <ErrorBanner message={(query.error as Error).message} />
      ) : cases.length === 0 ? (
        <EmptyState
          icon={<ShieldCheck className="h-6 w-6" />}
          title="No pending verification cases"
          description="All flagged GPS drift or manual verification requests have been resolved."
        />
      ) : (
        <div className="flex flex-col gap-4 max-w-4xl">
          {cases.map((item) => (
            <Card
              key={item.id}
              className="p-5 flex flex-col md:flex-row md:items-center justify-between gap-4"
            >
              <div className="flex flex-col gap-1.5 min-w-0">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="font-mono text-[12px] text-[#176B3A] tabular-nums">
                    {item.student?.studentNumber ?? 'UNKNOWN'}
                  </span>
                  <h2 className="text-[16px] font-semibold text-[#1B1B1E]">
                    {item.student
                      ? `${item.student.firstName} ${item.student.lastName}`
                      : 'Student'}
                  </h2>
                  <Badge
                    variant={
                      (item.locationDistanceMeters ?? 0) > 80 ? 'danger' : 'warning'
                    }
                  >
                    {item.locationDistanceMeters != null
                      ? `GPS ${item.locationDistanceMeters}m`
                      : 'Manual Review'}
                  </Badge>
                  <Badge variant="navy">{item.course.code}</Badge>
                </div>
                <p className="text-[14px] text-[#44474E]">
                  {item.reviewNote ??
                    `Submitted at ${new Date(item.createdAt).toLocaleTimeString('en-GH')} for ${item.venue?.name ?? 'lecture hall'}.`}
                </p>
                <p className="text-[12px] text-[#44474E] tabular-nums">
                  Passkey: {item.passkeyVerified ? 'Verified' : 'N/A'} · Time:{' '}
                  {new Date(item.createdAt).toLocaleTimeString('en-GH')}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                {item.hasSelfie && (
                  <Button
                    variant="secondary"
                    size="sm"
                    loading={selfieLoadingId === item.id}
                    onClick={() => void openSelfie(item.id)}
                  >
                    <Eye className="h-4 w-4" />
                    Inspect Selfie
                  </Button>
                )}
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setRejectTarget(item);
                    setRejectReason('');
                  }}
                >
                  Reject
                </Button>
                <Button
                  variant="success"
                  size="sm"
                  loading={approveMutation.isPending}
                  onClick={() => approveMutation.mutate(item.id)}
                >
                  <CheckCircle2 className="h-4 w-4" />
                  Approve Present
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* Reject Reason Modal */}
      {rejectTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <Card className="w-full max-w-md p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-headline text-[18px] font-semibold">
                Reject Verification Request
              </h3>
              <button
                type="button"
                onClick={() => setRejectTarget(null)}
                className="p-1 rounded hover:bg-[#F5F3F6]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="text-[13px] text-[#44474E]">
              Rejecting{' '}
              <span className="font-semibold text-[#1B1B1E]">
                {rejectTarget.student?.firstName} {rejectTarget.student?.lastName}
              </span>{' '}
              ({rejectTarget.student?.studentNumber}) requires an audit reason.
            </p>
            <textarea
              rows={3}
              required
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="e.g. Student not present inside Lecture Hall B2..."
              className="w-full rounded-[8px] border border-[#C4C6CF] p-3 text-[14px]"
            />
            <div className="flex justify-end gap-2.5">
              <Button variant="secondary" onClick={() => setRejectTarget(null)}>
                Cancel
              </Button>
              <Button
                variant="danger"
                disabled={!rejectReason.trim()}
                loading={rejectMutation.isPending}
                onClick={() =>
                  rejectMutation.mutate({ id: rejectTarget.id, note: rejectReason.trim() })
                }
              >
                Confirm Rejection
              </Button>
            </div>
          </Card>
        </div>
      )}

      {/* Private S3 Selfie Inspection Modal */}
      {selfieModalUrl && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <Card className="w-full max-w-sm p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-headline text-[16px] font-semibold">
                Private Check-In Selfie Evidence
              </h3>
              <button
                type="button"
                onClick={() => {
                  URL.revokeObjectURL(selfieModalUrl);
                  setSelfieModalUrl(null);
                }}
                className="p-1 rounded hover:bg-[#F5F3F6]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={selfieModalUrl}
              alt="Student check-in selfie evidence"
              className="w-full rounded-[12px] border border-[#C4C6CF] object-cover max-h-80"
            />
            <p className="text-[11px] text-[#44474E]">
              Served privately over authenticated API from encrypted S3 object storage.
            </p>
          </Card>
        </div>
      )}
    </DashboardShell>
  );
}
