'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, X } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useIctOverview } from '@/lib/admin-hooks';
import { DashboardShell, getAdminNav } from '@/components/layout/dashboard-shell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState, ErrorBanner, LoadingState } from '@/components/ui/states';

interface ReplacementItem {
  id: string;
  type: 'NORMAL' | 'LOST_COMPROMISED';
  reason: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'COMPLETED' | 'CANCELLED';
  channel: 'ONLINE' | 'IN_PERSON';
  createdAt: string;
  student: { id: string; studentNumber: string; firstName: string; lastName: string };
  oldDevice?: { deviceLabel?: string | null; status: string } | null;
}

export default function AdminReplacementsPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const overview = useIctOverview();
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [showInPerson, setShowInPerson] = useState(false);
  const [studentId, setStudentId] = useState('');
  const [type, setType] = useState<'NORMAL' | 'LOST_COMPROMISED'>('NORMAL');
  const [reason, setReason] = useState('');
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const query = useQuery({
    queryKey: ['admin-replacements', statusFilter, user?.id],
    queryFn: () =>
      apiFetch<ReplacementItem[]>(
        `/devices/replacement-requests${statusFilter !== 'ALL' ? `?status=${statusFilter}` : ''}`,
      ),
    enabled: Boolean(user),
  });

  const studentsQuery = useQuery({
    queryKey: ['admin-students-select'],
    queryFn: () =>
      apiFetch<{ items: Array<{ id: string; studentNumber: string; firstName: string; lastName: string }> }>(
        '/students?take=200',
      ),
    enabled: Boolean(user),
  });

  const inPersonMutation = useMutation({
    mutationFn: () =>
      apiFetch('/devices/replacement-requests/in-person', {
        method: 'POST',
        body: JSON.stringify({ studentId, type, reason: reason.trim() }),
      }),
    onSuccess: async () => {
      setShowInPerson(false);
      setReason('');
      await queryClient.invalidateQueries({ queryKey: ['admin-replacements'] });
      await queryClient.invalidateQueries({ queryKey: ['ict-overview'] });
    },
    onError: (err) => setErrMsg((err as Error).message),
  });

  const rows = query.data ?? [];

  return (
    <DashboardShell
      portalLabel="ICT Directorate"
      allowedRoles={['ICT_ADMIN', 'ADMIN']}
      navItems={getAdminNav(overview.data?.kpis.pendingReplacementsCount ?? 0)}
      pageTitle="Device Replacement Requests"
      pageSubtitle="Review student device replacement requests or log an in-person helpdesk request"
      headerActions={
        <Button
          onClick={() => {
            setErrMsg(null);
            setShowInPerson(true);
          }}
        >
          <Plus className="h-4 w-4" />
          Log In-Person Request
        </Button>
      }
    >
      <div className="flex items-center gap-2 flex-wrap">
        {['ALL', 'PENDING', 'APPROVED', 'COMPLETED', 'REJECTED'].map((st) => (
          <button
            key={st}
            type="button"
            onClick={() => setStatusFilter(st)}
            className={`px-3.5 py-2 rounded-full text-[12px] font-semibold cursor-pointer ${
              statusFilter === st
                ? 'bg-[#0F274A] text-white'
                : 'bg-white border border-[#C4C6CF] text-[#1B1B1E]'
            }`}
          >
            {st}
          </button>
        ))}
      </div>

      {query.isLoading ? (
        <LoadingState label="Loading replacement requests..." />
      ) : query.error ? (
        <ErrorBanner message={(query.error as Error).message} />
      ) : rows.length === 0 ? (
        <EmptyState
          title="No replacement requests"
          description="No requests match the selected status filter."
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead className="bg-[#EEF2F7] border-b border-[#CBD5E1]">
                <tr>
                  <th className="px-6 py-3 text-[12px] font-bold uppercase tracking-wide text-[#0F274A]">Ticket</th>
                  <th className="px-6 py-3 text-[12px] font-bold uppercase tracking-wide text-[#0F274A]">
                    Student
                  </th>
                  <th className="px-6 py-3 text-[12px] font-bold uppercase tracking-wide text-[#0F274A]">
                    Current Device &amp; State
                  </th>
                  <th className="px-6 py-3 text-[12px] font-bold uppercase tracking-wide text-[#0F274A]">
                    Reason
                  </th>
                  <th className="px-6 py-3 text-[12px] font-bold uppercase tracking-wide text-[#0F274A]">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {rows.map((r) => (
                  <tr key={r.id} className="hover:bg-[#F8FAFC] transition-colors">
                    <td className="px-6 py-4 font-mono text-[12px] text-[#0F274A]">
                      {r.id.slice(0, 8).toUpperCase()}
                    </td>
                    <td className="px-6 py-4">
                      <span className="font-mono text-[12px] text-[#0F274A]">
                        {r.student.studentNumber}
                      </span>
                      <p className="text-[14px] text-[#1B1B1E]">
                        {r.student.firstName} {r.student.lastName}
                      </p>
                    </td>
                    <td className="px-6 py-4 space-y-1">
                      <p className="text-[13px] text-[#44474E]">
                        {r.oldDevice?.deviceLabel ?? 'Registered Smartphone'}
                      </p>
                      <Badge
                        variant={
                          r.status === 'COMPLETED' || r.status === 'APPROVED'
                            ? 'success'
                            : r.status === 'PENDING'
                              ? 'warning'
                              : 'danger'
                        }
                      >
                        {r.status}
                      </Badge>
                    </td>
                    <td className="px-6 py-4">
                      <Badge variant={r.type === 'LOST_COMPROMISED' ? 'danger' : 'neutral'}>
                        {r.type === 'LOST_COMPROMISED' ? 'Lost / Compromised' : 'Normal'}
                      </Badge>
                      <p className="text-[12px] text-[#44474E] mt-1 max-w-xs truncate">
                        {r.reason}
                      </p>
                    </td>
                    <td className="px-6 py-4">
                      <Link href={`/admin/replacements/${r.id}`}>
                        <Button size="sm" variant="secondary">
                          Inspect
                        </Button>
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {showInPerson && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <Card className="w-full max-w-md p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-headline text-[18px] font-semibold">
                In-Person Replacement Request
              </h2>
              <button
                type="button"
                onClick={() => setShowInPerson(false)}
                className="p-1 rounded hover:bg-[#F5F3F6]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {errMsg && <ErrorBanner message={errMsg} />}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                inPersonMutation.mutate();
              }}
              className="space-y-3"
            >
              <label className="flex flex-col gap-1">
                <span className="text-[12px] font-semibold">Student</span>
                <select
                  required
                  value={studentId}
                  onChange={(e) => setStudentId(e.target.value)}
                  className="min-h-[42px] rounded-[8px] border border-[#C4C6CF] px-3 text-[13px]"
                >
                  <option value="">Select student...</option>
                  {(studentsQuery.data?.items ?? []).map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.studentNumber} — {s.firstName} {s.lastName}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-[12px] font-semibold">Replacement Type</span>
                <select
                  value={type}
                  onChange={(e) => setType(e.target.value as typeof type)}
                  className="min-h-[42px] rounded-[8px] border border-[#C4C6CF] px-3 text-[13px]"
                >
                  <option value="NORMAL">Normal Upgrade (Keep old active until swap)</option>
                  <option value="LOST_COMPROMISED">
                    Lost / Compromised (Revoke old immediately on approval)
                  </option>
                </select>
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-[12px] font-semibold">Verification Reason</span>
                <textarea
                  required
                  minLength={5}
                  rows={3}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Verified student ID in person at ICT Helpdesk..."
                  className="rounded-[8px] border border-[#C4C6CF] p-3 text-[14px]"
                />
              </label>
              <div className="flex justify-end gap-2 pt-2">
                <Button variant="secondary" onClick={() => setShowInPerson(false)}>
                  Cancel
                </Button>
                <Button type="submit" loading={inPersonMutation.isPending}>
                  Create Request
                </Button>
              </div>
            </form>
          </Card>
        </div>
      )}
    </DashboardShell>
  );
}
