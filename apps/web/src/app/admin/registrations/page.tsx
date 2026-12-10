'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Upload, X } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useIctOverview } from '@/lib/admin-hooks';
import { DashboardShell, getAdminNav } from '@/components/layout/dashboard-shell';
import { CsvImportModal } from '@/components/admin/csv-import-modal';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ErrorBanner, LoadingState } from '@/components/ui/states';

interface RegistrationRow {
  id: string;
  semester: string;
  status: 'ENROLLED' | 'DROPPED' | 'COMPLETED';
  student: { id: string; studentNumber: string; firstName: string; lastName: string };
  course: { id: string; code: string; title: string };
}

export default function AdminRegistrationsPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const overview = useIctOverview();
  const [showAdd, setShowAdd] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [studentId, setStudentId] = useState('');
  const [courseId, setCourseId] = useState('');
  const [semester, setSemester] = useState('2026/2027-SEM1');
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const query = useQuery({
    queryKey: ['admin-registrations', user?.id],
    queryFn: () => apiFetch<RegistrationRow[]>('/registrations'),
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

  const coursesQuery = useQuery({
    queryKey: ['admin-courses-select'],
    queryFn: () => apiFetch<Array<{ id: string; code: string; title: string }>>('/courses'),
    enabled: Boolean(user),
  });

  const enrollMutation = useMutation({
    mutationFn: () =>
      apiFetch('/registrations', {
        method: 'POST',
        body: JSON.stringify({ studentId, courseId, semester }),
      }),
    onSuccess: async () => {
      setShowAdd(false);
      await queryClient.invalidateQueries({ queryKey: ['admin-registrations'] });
    },
    onError: (err) => setErrMsg((err as Error).message),
  });

  const toggleMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      apiFetch(`/registrations/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['admin-registrations'] });
    },
  });

  return (
    <DashboardShell
      portalLabel="ICT Directorate"
      allowedRoles={['ICT_ADMIN', 'ADMIN']}
      navItems={getAdminNav(overview.data?.kpis.pendingReplacementsCount ?? 0)}
      pageTitle="Course Registrations"
      pageSubtitle="Standalone semester enrollment management (MIS integration planned for future release)"
      headerActions={
        <div className="flex flex-wrap items-center gap-2.5">
          <Button
            variant="secondary"
            onClick={() => {
              setErrMsg(null);
              setShowAdd(true);
            }}
          >
            <Plus className="h-4 w-4" />
            Add Registration
          </Button>
          <Button onClick={() => setShowImport(true)}>
            <Upload className="h-4 w-4" />
            Import CSV / Excel
          </Button>
        </div>
      }
    >
      {query.isLoading ? (
        <LoadingState label="Loading course registrations..." />
      ) : query.error ? (
        <ErrorBanner message={(query.error as Error).message} />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead className="bg-[#EEF2F7] border-b border-[#CBD5E1]">
                <tr>
                  <th className="px-6 py-3 text-[12px] font-bold uppercase tracking-wide text-[#176B3A]">
                    Student ID
                  </th>
                  <th className="px-6 py-3 text-[12px] font-bold uppercase tracking-wide text-[#176B3A]">
                    Student Name
                  </th>
                  <th className="px-6 py-3 text-[12px] font-bold uppercase tracking-wide text-[#176B3A]">
                    Course
                  </th>
                  <th className="px-6 py-3 text-[12px] font-bold uppercase tracking-wide text-[#176B3A]">
                    Eligibility
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {(query.data ?? []).map((r) => (
                  <tr key={r.id} className="hover:bg-[#F8FAFC] transition-colors">
                    <td className="px-6 py-4 font-mono text-[12px] font-semibold text-[#176B3A]">
                      {r.student.studentNumber}
                    </td>
                    <td className="px-6 py-4 text-[14px] font-medium text-[#0F172A]">
                      {r.student.firstName} {r.student.lastName}
                    </td>
                    <td className="px-6 py-4 font-mono text-[12px] text-[#334155]">
                      {r.course.code} · {r.semester}
                    </td>
                    <td className="px-6 py-4">
                      <div className="flex items-center gap-3">
                        <Badge variant={r.status === 'ENROLLED' ? 'success' : 'danger'}>
                          {r.status === 'ENROLLED' ? 'Eligible' : r.status}
                        </Badge>
                        <Button
                          size="sm"
                          variant={r.status === 'ENROLLED' ? 'outline' : 'secondary'}
                          onClick={() =>
                            toggleMutation.mutate({
                              id: r.id,
                              status: r.status === 'ENROLLED' ? 'DROPPED' : 'ENROLLED',
                            })
                          }
                        >
                          {r.status === 'ENROLLED' ? 'Drop' : 'Re-enroll'}
                        </Button>
                      </div>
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
              <h2 className="font-headline text-[18px] font-semibold">Add Registration</h2>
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
                enrollMutation.mutate();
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
                <span className="text-[12px] font-semibold">Course</span>
                <select
                  required
                  value={courseId}
                  onChange={(e) => setCourseId(e.target.value)}
                  className="min-h-[42px] rounded-[8px] border border-[#C4C6CF] px-3 text-[13px]"
                >
                  <option value="">Select course...</option>
                  {(coursesQuery.data ?? []).map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.code} — {c.title}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-[12px] font-semibold">Semester</span>
                <input
                  required
                  value={semester}
                  onChange={(e) => setSemester(e.target.value)}
                  className="min-h-[42px] rounded-[8px] border border-[#C4C6CF] px-3 font-mono text-[13px]"
                />
              </label>
              <div className="flex justify-end gap-2 pt-2">
                <Button variant="secondary" onClick={() => setShowAdd(false)}>
                  Cancel
                </Button>
                <Button type="submit" loading={enrollMutation.isPending}>
                  Enroll Student
                </Button>
              </div>
            </form>
          </Card>
        </div>
      )}

      {showImport && (
        <CsvImportModal
          title="Import Course Registrations (CSV / Excel)"
          endpoint="/imports/registrations"
          templateHint="studentNumber, courseCode, semester, status"
          onClose={() => setShowImport(false)}
          onSuccess={() =>
            void queryClient.invalidateQueries({ queryKey: ['admin-registrations'] })
          }
        />
      )}
    </DashboardShell>
  );
}
