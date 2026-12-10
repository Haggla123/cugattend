'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Edit3, X } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useLecturerOverview } from '@/lib/lecturer-hooks';
import { DashboardShell, getLecturerNav } from '@/components/layout/dashboard-shell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState, ErrorBanner, LoadingState } from '@/components/ui/states';

interface AttendanceRecordRow {
  id: string;
  status: 'PRESENT' | 'LATE' | 'ABSENT' | 'EXCUSED';
  source: 'CHECK_IN' | 'MANUAL';
  correctionReason?: string | null;
  createdAt: string;
  student: { id: string; studentNumber: string; firstName: string; lastName: string };
  session: {
    id: string;
    title?: string | null;
    scheduledStart: string;
    course: { code: string; title: string };
    venue?: { name: string } | null;
  };
}

export default function LecturerRecordsPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const overview = useLecturerOverview();
  const [courseFilter, setCourseFilter] = useState('');
  const [editing, setEditing] = useState<AttendanceRecordRow | null>(null);
  const [newStatus, setNewStatus] = useState<'PRESENT' | 'LATE' | 'ABSENT' | 'EXCUSED'>('EXCUSED');
  const [reason, setReason] = useState('');
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const query = useQuery({
    queryKey: ['attendance-records', courseFilter, user?.id],
    queryFn: () =>
      apiFetch<{ items: AttendanceRecordRow[]; total: number }>(
        `/attendance/records${courseFilter ? `?courseId=${encodeURIComponent(courseFilter)}` : ''}`,
      ),
    enabled: Boolean(user),
  });

  const correctMutation = useMutation({
    mutationFn: () =>
      apiFetch(`/attendance/records/${editing!.id}/correct`, {
        method: 'POST',
        body: JSON.stringify({ status: newStatus, reason: reason.trim() }),
      }),
    onSuccess: async () => {
      setEditing(null);
      setReason('');
      await queryClient.invalidateQueries({ queryKey: ['attendance-records'] });
    },
    onError: (err) => setErrMsg((err as Error).message),
  });

  const rows = query.data?.items ?? [];

  return (
    <DashboardShell
      portalLabel="Lecturer Portal"
      allowedRoles={['LECTURER', 'ICT_ADMIN', 'ADMIN']}
      navItems={getLecturerNav(
        overview.data?.pendingCasesCount ?? 0,
        overview.data?.activeSessions[0]?.id,
      )}
      pageTitle="Attendance Records"
      pageSubtitle="Official attendance ledger with audited manual override support"
      headerActions={
        <select
          value={courseFilter}
          onChange={(e) => setCourseFilter(e.target.value)}
          className="min-h-[40px] px-3 rounded-[8px] border border-[#C4C6CF] bg-white text-[13px]"
        >
          <option value="">All Courses</option>
          {(overview.data?.courses ?? []).map((c) => (
            <option key={c.id} value={c.id}>
              {c.code} — {c.title}
            </option>
          ))}
        </select>
      }
    >
      {query.isLoading ? (
        <LoadingState label="Loading attendance records..." />
      ) : query.error ? (
        <ErrorBanner message={(query.error as Error).message} />
      ) : rows.length === 0 ? (
        <EmptyState
          title="No attendance records found"
          description="Official attendance records appear here once students check in or sessions close."
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead className="bg-[#EEF2F7] border-b border-[#CBD5E1]">
                <tr>
                  <th className="px-5 py-3 text-[12px] font-bold uppercase tracking-wide text-[#0F274A]">Student</th>
                  <th className="px-5 py-3 text-[12px] font-bold uppercase tracking-wide text-[#0F274A]">Course &amp; Topic</th>
                  <th className="px-5 py-3 text-[12px] font-bold uppercase tracking-wide text-[#0F274A]">Date</th>
                  <th className="px-5 py-3 text-[12px] font-bold uppercase tracking-wide text-[#0F274A]">Venue</th>
                  <th className="px-5 py-3 text-[12px] font-bold uppercase tracking-wide text-[#0F274A]">Status</th>
                  <th className="px-5 py-3 text-[12px] font-bold uppercase tracking-wide text-[#0F274A]">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {rows.map((r) => (
                  <tr key={r.id} className="hover:bg-[#F8FAFC] transition-colors">
                    <td className="px-5 py-3.5">
                      <p className="font-mono text-[12px] text-[#0F274A]">
                        {r.student.studentNumber}
                      </p>
                      <p className="text-[13px] text-[#1B1B1E]">
                        {r.student.firstName} {r.student.lastName}
                      </p>
                    </td>
                    <td className="px-5 py-3.5">
                      <p className="font-mono text-[12px] font-semibold text-[#1B1B1E]">
                        {r.session.course.code}
                      </p>
                      <p className="text-[12px] text-[#44474E]">
                        {r.session.title ?? r.session.course.title}
                      </p>
                    </td>
                    <td className="px-5 py-3.5 font-mono text-[12px] text-[#44474E] tabular-nums">
                      {new Date(r.session.scheduledStart).toLocaleDateString('en-GH', {
                        day: '2-digit',
                        month: 'short',
                        year: 'numeric',
                      })}
                    </td>
                    <td className="px-5 py-3.5 text-[13px] text-[#44474E]">
                      {r.session.venue?.name ?? 'Main Hall'}
                    </td>
                    <td className="px-5 py-3.5">
                      <div className="flex flex-col gap-1 items-start">
                        <Badge
                          variant={
                            r.status === 'PRESENT'
                              ? 'success'
                              : r.status === 'LATE'
                                ? 'warning'
                                : r.status === 'EXCUSED'
                                  ? 'info'
                                  : 'danger'
                          }
                        >
                          {r.status}
                        </Badge>
                        {r.correctionReason && (
                          <span className="text-[11px] text-[#44474E] truncate max-w-[160px]">
                            {r.correctionReason}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-5 py-3.5">
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                          setEditing(r);
                          setNewStatus(r.status === 'ABSENT' ? 'EXCUSED' : 'ABSENT');
                          setReason('');
                          setErrMsg(null);
                        }}
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                        Override
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <Card className="w-full max-w-md p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-headline text-[18px] font-semibold">
                Manual Attendance Override
              </h3>
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="p-1 rounded hover:bg-[#F5F3F6]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="text-[13px] text-[#44474E]">
              Changing official status for{' '}
              <span className="font-semibold text-[#1B1B1E]">
                {editing.student.firstName} {editing.student.lastName}
              </span>{' '}
              ({editing.student.studentNumber}). All overrides are logged to the Audit Trail.
            </p>
            {errMsg && <ErrorBanner message={errMsg} />}
            <label className="flex flex-col gap-1.5">
              <span className="text-[12px] font-semibold">New Final Status</span>
              <select
                value={newStatus}
                onChange={(e) => setNewStatus(e.target.value as typeof newStatus)}
                className="min-h-[44px] rounded-[8px] border border-[#C4C6CF] px-3 text-[14px]"
              >
                <option value="PRESENT">Present</option>
                <option value="LATE">Late</option>
                <option value="ABSENT">Absent</option>
                <option value="EXCUSED">Excused</option>
              </select>
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-[12px] font-semibold">Authorised Reason (required)</span>
              <textarea
                rows={3}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="e.g. Approved medical excuse submitted to department..."
                className="rounded-[8px] border border-[#C4C6CF] p-3 text-[14px]"
              />
            </label>
            <div className="flex justify-end gap-2.5">
              <Button variant="secondary" onClick={() => setEditing(null)}>
                Cancel
              </Button>
              <Button
                disabled={!reason.trim()}
                loading={correctMutation.isPending}
                onClick={() => correctMutation.mutate()}
              >
                Save Override
              </Button>
            </div>
          </Card>
        </div>
      )}
    </DashboardShell>
  );
}
