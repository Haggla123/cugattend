'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Upload, UserPlus, X } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useIctOverview } from '@/lib/admin-hooks';
import { DashboardShell, getAdminNav } from '@/components/layout/dashboard-shell';
import { CsvImportModal } from '@/components/admin/csv-import-modal';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ErrorBanner, LoadingState, SuccessBanner } from '@/components/ui/states';

interface LecturerRow {
  id: string;
  staffNumber: string;
  firstName: string;
  lastName: string;
  title?: string | null;
  status: string;
  department?: { id: string; code: string; name: string } | null;
  courses: Array<{ id: string; code: string; title: string }>;
}

interface DeptItem {
  id: string;
  code: string;
  name: string;
}

export default function AdminLecturersPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const overview = useIctOverview();
  const [showAdd, setShowAdd] = useState(false);
  const [showImport, setShowImport] = useState(false);

  const [staffNumber, setStaffNumber] = useState('');
  const [title, setTitle] = useState('Dr');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [deptId, setDeptId] = useState('');
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const query = useQuery({
    queryKey: ['admin-lecturers', user?.id],
    queryFn: () => apiFetch<LecturerRow[]>('/lecturers'),
    enabled: Boolean(user),
  });

  const deptsQuery = useQuery({
    queryKey: ['departments'],
    queryFn: () => apiFetch<DeptItem[]>('/departments'),
    enabled: Boolean(user),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ invitation: { activationLink?: string; deliveryMessage: string } }>('/staff', {
        method: 'POST',
        body: JSON.stringify({
          fullName: `${title.trim()} ${firstName.trim()} ${lastName.trim()}`.trim(),
          role: 'LECTURER',
          staffNumber: staffNumber.trim().toUpperCase(),
          title: title.trim() || undefined,
          email: email.trim(),
          departmentId: deptId || undefined,
        }),
      }),
    onSuccess: async (result) => {
      setSuccessMsg(result.invitation.activationLink
        ? `Lecturer account created. Email was not sent; share this activation link through an approved channel: ${result.invitation.activationLink}`
        : result.invitation.deliveryMessage);
      setShowAdd(false);
      setStaffNumber('');
      setFirstName('');
      setLastName('');
      setEmail('');
      setErrMsg(null);
      await queryClient.invalidateQueries({ queryKey: ['admin-lecturers'] });
    },
    onError: (err) => setErrMsg((err as Error).message),
  });

  return (
    <DashboardShell
      portalLabel="ICT Directorate"
      allowedRoles={['ICT_ADMIN', 'ADMIN']}
      navItems={getAdminNav(overview.data?.kpis.pendingReplacementsCount ?? 0)}
      pageTitle="Lecturer Management"
      pageSubtitle="Provision academic staff accounts and inspect assigned courses"
      headerActions={
        <div className="flex flex-wrap items-center gap-2.5">
          <Button variant="secondary" onClick={() => setShowImport(true)}>
            <Upload className="h-4 w-4" />
            Import CSV / Excel
          </Button>
          <Button
            onClick={() => {
              setErrMsg(null);
              setShowAdd(true);
            }}
          >
            <UserPlus className="h-4 w-4" />
            Provision Lecturer
          </Button>
        </div>
      }
    >
      {successMsg && <SuccessBanner title="Invitation status" message={successMsg} />}
      {errMsg && <ErrorBanner message={errMsg} />}
      {query.isLoading ? (
        <LoadingState label="Loading lecturers..." />
      ) : query.error ? (
        <ErrorBanner message={(query.error as Error).message} />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead className="bg-[#EEF2F7] border-b border-[#CBD5E1]">
                <tr>
                  <th className="px-6 py-3 text-[12px] font-bold uppercase tracking-wide text-[#0F274A]">
                    Staff ID
                  </th>
                  <th className="px-6 py-3 text-[12px] font-bold uppercase tracking-wide text-[#0F274A]">Name</th>
                  <th className="px-6 py-3 text-[12px] font-bold uppercase tracking-wide text-[#0F274A]">
                    Department
                  </th>
                  <th className="px-6 py-3 text-[12px] font-bold uppercase tracking-wide text-[#0F274A]">
                    Assigned Courses
                  </th>
                  <th className="px-6 py-3 text-[12px] font-bold uppercase tracking-wide text-[#0F274A]">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {(query.data ?? []).map((l) => (
                  <tr key={l.id} className="hover:bg-[#F8FAFC] transition-colors">
                    <td className="px-6 py-4 font-mono text-[12px] text-[#0F274A]">
                      {l.staffNumber}
                    </td>
                    <td className="px-6 py-4 text-[14px] font-medium text-[#1B1B1E]">
                      {l.title ? `${l.title}. ` : ''}
                      {l.firstName} {l.lastName}
                    </td>
                    <td className="px-6 py-4 text-[13px] text-[#44474E]">
                      {l.department?.name ?? 'General'}
                    </td>
                    <td className="px-6 py-4 font-mono text-[12px] text-[#0F274A]">
                      {l.courses.length > 0
                        ? l.courses.map((c) => c.code).join(', ')
                        : 'None assigned'}
                    </td>
                    <td className="px-6 py-4">
                      <Badge variant={l.status === 'ACTIVE' ? 'success' : 'danger'}>
                        {l.status}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {showAdd && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <Card className="w-full max-w-md p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-headline text-[18px] font-semibold">Provision Lecturer</h2>
              <button
                type="button"
                onClick={() => setShowAdd(false)}
                className="p-1 rounded hover:bg-[#F5F3F6]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {errMsg && <ErrorBanner message={errMsg} />}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                createMutation.mutate();
              }}
              className="space-y-3"
            >
              <div className="grid grid-cols-2 gap-3">
                <label className="flex flex-col gap-1">
                  <span className="text-[12px] font-semibold">Staff ID</span>
                  <input
                    required
                    value={staffNumber}
                    onChange={(e) => setStaffNumber(e.target.value)}
                    placeholder="L-0014"
                    className="min-h-[42px] rounded-[8px] border border-[#C4C6CF] px-3 font-mono text-[13px]"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-[12px] font-semibold">Title</span>
                  <input
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Dr / Prof / Mr"
                    className="min-h-[42px] rounded-[8px] border border-[#C4C6CF] px-3 text-[14px]"
                  />
                </label>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <label className="flex flex-col gap-1">
                  <span className="text-[12px] font-semibold">First Name</span>
                  <input
                    required
                    value={firstName}
                    onChange={(e) => setFirstName(e.target.value)}
                    className="min-h-[42px] rounded-[8px] border border-[#C4C6CF] px-3 text-[14px]"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-[12px] font-semibold">Last Name</span>
                  <input
                    required
                    value={lastName}
                    onChange={(e) => setLastName(e.target.value)}
                    className="min-h-[42px] rounded-[8px] border border-[#C4C6CF] px-3 text-[14px]"
                  />
                </label>
              </div>
              <label className="flex flex-col gap-1">
                <span className="text-[12px] font-semibold">Institutional Email</span>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="lecturer@cug.edu.gh"
                  className="min-h-[42px] rounded-[8px] border border-[#C4C6CF] px-3 text-[14px]"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-[12px] font-semibold">Department</span>
                <select
                  value={deptId}
                  onChange={(e) => setDeptId(e.target.value)}
                  className="min-h-[42px] rounded-[8px] border border-[#C4C6CF] px-3 text-[13px]"
                >
                  <option value="">Select department</option>
                  {(deptsQuery.data ?? []).map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name} ({d.code})
                    </option>
                  ))}
                </select>
              </label>
              <div className="flex justify-end gap-2 pt-2">
                <Button variant="secondary" onClick={() => setShowAdd(false)}>
                  Cancel
                </Button>
                <Button type="submit" loading={createMutation.isPending}>
                  Provision Lecturer
                </Button>
              </div>
            </form>
          </Card>
        </div>
      )}

      {showImport && (
        <CsvImportModal
          title="Import Lecturers (CSV / Excel)"
          endpoint="/imports/lecturers"
          templateHint="staffNumber, title, firstName, lastName, email, departmentCode"
          onClose={() => setShowImport(false)}
          onSuccess={() => void queryClient.invalidateQueries({ queryKey: ['admin-lecturers'] })}
        />
      )}
    </DashboardShell>
  );
}
