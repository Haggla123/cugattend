'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Search, Upload, UserPlus, X } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useIctOverview } from '@/lib/admin-hooks';
import { DashboardShell, getAdminNav } from '@/components/layout/dashboard-shell';
import { CsvImportModal } from '@/components/admin/csv-import-modal';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ErrorBanner, LoadingState } from '@/components/ui/states';

interface StudentRow {
  id: string;
  studentNumber: string;
  firstName: string;
  lastName: string;
  program?: string | null;
  yearLevel?: number | null;
  status: string;
  department?: { id: string; code: string; name: string; faculty?: string | null } | null;
  devices: Array<{ id: string; status: string; deviceLabel?: string | null }>;
  replacementRequests: Array<{ id: string; status: string }>;
}

interface DepartmentItem {
  id: string;
  code: string;
  name: string;
  faculty?: string | null;
}

export default function AdminStudentsPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const overview = useIctOverview();
  const [search, setSearch] = useState('');
  const [deptId, setDeptId] = useState('');
  const [showImport, setShowImport] = useState(false);
  const [showAdd, setShowAdd] = useState(false);

  const [studentNumber, setStudentNumber] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [program, setProgram] = useState('BSc. Computer Science');
  const [yearLevel, setYearLevel] = useState(1);
  const [newDeptId, setNewDeptId] = useState('');
  const [formErr, setFormErr] = useState<string | null>(null);

  const query = useQuery({
    queryKey: ['admin-students', search, deptId, user?.id],
    queryFn: () => {
      const qs = new URLSearchParams();
      if (search.trim()) qs.set('search', search.trim());
      if (deptId) qs.set('departmentId', deptId);
      return apiFetch<{ items: StudentRow[]; total: number }>(`/students?${qs.toString()}`);
    },
    enabled: Boolean(user),
  });

  const deptsQuery = useQuery({
    queryKey: ['departments'],
    queryFn: () => apiFetch<DepartmentItem[]>('/departments'),
    enabled: Boolean(user),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiFetch('/students', {
        method: 'POST',
        body: JSON.stringify({
          studentNumber: studentNumber.trim().toUpperCase(),
          firstName: firstName.trim(),
          lastName: lastName.trim(),
          program: program.trim(),
          yearLevel,
          departmentId: newDeptId || undefined,
        }),
      }),
    onSuccess: async () => {
      setShowAdd(false);
      setStudentNumber('');
      setFirstName('');
      setLastName('');
      await queryClient.invalidateQueries({ queryKey: ['admin-students'] });
      await queryClient.invalidateQueries({ queryKey: ['ict-overview'] });
    },
    onError: (err) => setFormErr((err as Error).message),
  });

  const statusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      apiFetch(`/students/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['admin-students'] });
    },
  });

  const students = query.data?.items ?? [];

  return (
    <DashboardShell
      portalLabel="ICT Directorate"
      allowedRoles={['ICT_ADMIN', 'ADMIN']}
      navItems={getAdminNav(overview.data?.kpis.pendingReplacementsCount ?? 0)}
      pageTitle="Student Management"
      pageSubtitle={`${query.data?.total ?? students.length} students · Academic Year 2026/2027`}
      headerActions={
        <div className="flex flex-wrap items-center gap-2.5">
          <Button variant="secondary" onClick={() => setShowImport(true)}>
            <Upload className="h-4 w-4" />
            Import CSV / Excel
          </Button>
          <Button
            onClick={() => {
              setFormErr(null);
              setShowAdd(true);
            }}
          >
            <UserPlus className="h-4 w-4" />
            Add Student
          </Button>
        </div>
      }
    >
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="relative w-full max-w-md flex items-center">
          <Search className="h-4 w-4 text-[#44474E] absolute left-3.5" aria-hidden="true" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by Index Number, name, or program..."
            className="w-full min-h-[44px] pl-10 pr-4 rounded-[8px] bg-white border border-[#C4C6CF] text-[14px]"
          />
        </div>

        <select
          value={deptId}
          onChange={(e) => setDeptId(e.target.value)}
          className="min-h-[44px] px-3.5 rounded-[8px] bg-white border border-[#C4C6CF] text-[14px]"
        >
          <option value="">All Departments</option>
          {(deptsQuery.data ?? []).map((d) => (
            <option key={d.id} value={d.id}>
              {d.name} ({d.code})
            </option>
          ))}
        </select>
      </div>

      {query.isLoading ? (
        <LoadingState label="Loading students..." />
      ) : query.error ? (
        <ErrorBanner message={(query.error as Error).message} />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead className="bg-[#EEF2F7] border-b border-[#CBD5E1]">
                <tr>
                  <th className="px-6 py-3 text-[12px] font-bold uppercase tracking-wide text-[#176B3A]">
                    Index Number
                  </th>
                  <th className="px-6 py-3 text-[12px] font-bold uppercase tracking-wide text-[#176B3A]">
                    Full Name
                  </th>
                  <th className="px-6 py-3 text-[12px] font-bold uppercase tracking-wide text-[#176B3A]">
                    Program &amp; Level
                  </th>
                  <th className="px-6 py-3 text-[12px] font-bold uppercase tracking-wide text-[#176B3A]">
                    Primary Device Label
                  </th>
                  <th className="px-6 py-3 text-[12px] font-bold uppercase tracking-wide text-[#176B3A]">
                    Status
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {students.map((s) => {
                  const dev = s.devices[0];
                  const pendingRep = s.replacementRequests[0];
                  return (
                    <tr key={s.id} className="hover:bg-[#F8FAFC] transition-colors">
                      <td className="px-6 py-4 font-mono text-[12px] font-semibold text-[#176B3A]">
                        {s.studentNumber}
                      </td>
                      <td className="px-6 py-4 text-[14px] font-medium text-[#0F172A]">
                        {s.firstName} {s.lastName}
                      </td>
                      <td className="px-6 py-4 text-[13px] text-[#475569]">
                        {s.program ?? s.department?.name ?? 'General'} · L{(s.yearLevel ?? 1) * 100}
                      </td>
                      <td className="px-6 py-4 text-[13px] text-[#334155]">
                        {dev ? dev.deviceLabel ?? 'Registered Device' : 'Unregistered'}
                      </td>
                      <td className="px-6 py-4">
                        <div className="flex items-center gap-2.5">
                          <Badge
                            variant={
                              s.status !== 'ACTIVE'
                                ? 'danger'
                                : pendingRep
                                  ? 'warning'
                                  : dev?.status === 'ACTIVE'
                                    ? 'success'
                                    : 'info'
                            }
                          >
                            {s.status !== 'ACTIVE'
                              ? s.status
                              : pendingRep
                                ? 'Replace Pending'
                                : dev?.status === 'ACTIVE'
                                  ? 'Active'
                                  : 'Needs Binding'}
                          </Badge>
                          <Button
                            size="sm"
                            variant={s.status === 'ACTIVE' ? 'outline' : 'secondary'}
                            onClick={() =>
                              statusMutation.mutate({
                                id: s.id,
                                status: s.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE',
                              })
                            }
                          >
                            {s.status === 'ACTIVE' ? 'Suspend' : 'Activate'}
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {showAdd && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <Card className="w-full max-w-md p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-headline text-[18px] font-semibold">Add Student</h2>
              <button
                type="button"
                onClick={() => setShowAdd(false)}
                className="p-1 rounded hover:bg-[#F5F3F6]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {formErr && <ErrorBanner message={formErr} />}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                createMutation.mutate();
              }}
              className="space-y-3"
            >
              <label className="flex flex-col gap-1">
                <span className="text-[12px] font-semibold">Index Number</span>
                <input
                  required
                  value={studentNumber}
                  onChange={(e) => setStudentNumber(e.target.value)}
                  placeholder="CUG/26/0150"
                  className="min-h-[42px] rounded-[8px] border border-[#C4C6CF] px-3 font-mono text-[13px]"
                />
              </label>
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
                <span className="text-[12px] font-semibold">Program</span>
                <input
                  value={program}
                  onChange={(e) => setProgram(e.target.value)}
                  className="min-h-[42px] rounded-[8px] border border-[#C4C6CF] px-3 text-[14px]"
                />
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label className="flex flex-col gap-1">
                  <span className="text-[12px] font-semibold">Department</span>
                  <select
                    value={newDeptId}
                    onChange={(e) => setNewDeptId(e.target.value)}
                    className="min-h-[42px] rounded-[8px] border border-[#C4C6CF] px-3 text-[13px]"
                  >
                    <option value="">Default</option>
                    {(deptsQuery.data ?? []).map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.code}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-[12px] font-semibold">Year Level</span>
                  <select
                    value={yearLevel}
                    onChange={(e) => setYearLevel(Number(e.target.value))}
                    className="min-h-[42px] rounded-[8px] border border-[#C4C6CF] px-3 text-[13px]"
                  >
                    <option value={1}>Level 100</option>
                    <option value={2}>Level 200</option>
                    <option value={3}>Level 300</option>
                    <option value={4}>Level 400</option>
                  </select>
                </label>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <Button variant="secondary" onClick={() => setShowAdd(false)}>
                  Cancel
                </Button>
                <Button type="submit" loading={createMutation.isPending}>
                  Create Student
                </Button>
              </div>
            </form>
          </Card>
        </div>
      )}

      {showImport && (
        <CsvImportModal
          title="Import Students (CSV / Excel)"
          endpoint="/imports/students"
          templateHint="studentNumber, firstName, lastName, program, yearLevel, departmentCode, email"
          onClose={() => setShowImport(false)}
          onSuccess={() => {
            void queryClient.invalidateQueries({ queryKey: ['admin-students'] });
            void queryClient.invalidateQueries({ queryKey: ['ict-overview'] });
          }}
        />
      )}
    </DashboardShell>
  );
}
