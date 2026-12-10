'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Upload, X } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useIctOverview } from '@/lib/admin-hooks';
import { DashboardShell, getAdminNav } from '@/components/layout/dashboard-shell';
import { CsvImportModal } from '@/components/admin/csv-import-modal';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ErrorBanner, LoadingState } from '@/components/ui/states';

interface CourseRow {
  id: string;
  code: string;
  title: string;
  section?: string | null;
  credits: number;
  semester?: string | null;
  lecturer?: { id: string; firstName: string; lastName: string; title?: string | null } | null;
  _count: { registrations: number; sessions: number };
}

interface LecturerItem {
  id: string;
  firstName: string;
  lastName: string;
  title?: string | null;
}

export default function AdminCoursesPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const overview = useIctOverview();
  const [showAdd, setShowAdd] = useState(false);
  const [showImport, setShowImport] = useState(false);

  const [code, setCode] = useState('');
  const [title, setTitle] = useState('');
  const [section, setSection] = useState('Section A');
  const [credits, setCredits] = useState(3);
  const [lecturerId, setLecturerId] = useState('');
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const query = useQuery({
    queryKey: ['admin-courses', user?.id],
    queryFn: () => apiFetch<CourseRow[]>('/courses'),
    enabled: Boolean(user),
  });

  const lecturersQuery = useQuery({
    queryKey: ['admin-lecturers-select'],
    queryFn: () => apiFetch<LecturerItem[]>('/lecturers'),
    enabled: Boolean(user),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiFetch('/courses', {
        method: 'POST',
        body: JSON.stringify({
          code: code.trim().toUpperCase(),
          title: title.trim(),
          section: section.trim() || 'Section A',
          credits,
          semester: '2026/2027-SEM1',
          lecturerId: lecturerId || undefined,
        }),
      }),
    onSuccess: async () => {
      setShowAdd(false);
      setCode('');
      setTitle('');
      await queryClient.invalidateQueries({ queryKey: ['admin-courses'] });
    },
    onError: (err) => setErrMsg((err as Error).message),
  });

  return (
    <DashboardShell
      portalLabel="ICT Directorate"
      allowedRoles={['ICT_ADMIN', 'ADMIN']}
      navItems={getAdminNav(overview.data?.kpis.pendingReplacementsCount ?? 0)}
      pageTitle="Course Management"
      pageSubtitle="Manage course catalog, sections, and assigned lead lecturers"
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
            <Plus className="h-4 w-4" />
            Create Course
          </Button>
        </div>
      }
    >
      {query.isLoading ? (
        <LoadingState label="Loading courses..." />
      ) : query.error ? (
        <ErrorBanner message={(query.error as Error).message} />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead className="bg-[#EEF2F7] border-b border-[#CBD5E1]">
                <tr>
                  <th className="px-6 py-3 text-[12px] font-bold uppercase tracking-wide text-[#176B3A]">Code</th>
                  <th className="px-6 py-3 text-[12px] font-bold uppercase tracking-wide text-[#176B3A]">
                    Course Title
                  </th>
                  <th className="px-6 py-3 text-[12px] font-bold uppercase tracking-wide text-[#176B3A]">
                    Lead Lecturer
                  </th>
                  <th className="px-6 py-3 text-[12px] font-bold uppercase tracking-wide text-[#176B3A]">
                    Enrolled
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {(query.data ?? []).map((c) => (
                  <tr key={c.id} className="hover:bg-[#F8FAFC] transition-colors">
                    <td className="px-6 py-4 font-mono text-[13px] font-semibold text-[#176B3A]">
                      {c.code}
                    </td>
                    <td className="px-6 py-4 text-[14px] text-[#1B1B1E]">
                      {c.title}{' '}
                      <span className="text-[12px] text-[#44474E]">
                        ({c.section ?? 'Section A'})
                      </span>
                    </td>
                    <td className="px-6 py-4 text-[13px] text-[#44474E]">
                      {c.lecturer
                        ? `${c.lecturer.title ? `${c.lecturer.title}. ` : ''}${c.lecturer.firstName} ${c.lecturer.lastName}`
                        : 'Unassigned'}
                    </td>
                    <td className="px-6 py-4 font-mono text-[13px] tabular-nums">
                      {c._count.registrations} students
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
              <h2 className="font-headline text-[18px] font-semibold">Create Course</h2>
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
                  <span className="text-[12px] font-semibold">Course Code</span>
                  <input
                    required
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    placeholder="CSC 320"
                    className="min-h-[42px] rounded-[8px] border border-[#C4C6CF] px-3 font-mono text-[13px]"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-[12px] font-semibold">Credits</span>
                  <input
                    type="number"
                    min={1}
                    max={6}
                    value={credits}
                    onChange={(e) => setCredits(Number(e.target.value))}
                    className="min-h-[42px] rounded-[8px] border border-[#C4C6CF] px-3 font-mono text-[13px]"
                  />
                </label>
              </div>
              <label className="flex flex-col gap-1">
                <span className="text-[12px] font-semibold">Course Title</span>
                <input
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Software Engineering"
                  className="min-h-[42px] rounded-[8px] border border-[#C4C6CF] px-3 text-[14px]"
                />
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label className="flex flex-col gap-1">
                  <span className="text-[12px] font-semibold">Section</span>
                  <input
                    value={section}
                    onChange={(e) => setSection(e.target.value)}
                    className="min-h-[42px] rounded-[8px] border border-[#C4C6CF] px-3 text-[13px]"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-[12px] font-semibold">Lead Lecturer</span>
                  <select
                    value={lecturerId}
                    onChange={(e) => setLecturerId(e.target.value)}
                    className="min-h-[42px] rounded-[8px] border border-[#C4C6CF] px-3 text-[13px]"
                  >
                    <option value="">Unassigned</option>
                    {(lecturersQuery.data ?? []).map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.firstName} {l.lastName}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <Button variant="secondary" onClick={() => setShowAdd(false)}>
                  Cancel
                </Button>
                <Button type="submit" loading={createMutation.isPending}>
                  Create Course
                </Button>
              </div>
            </form>
          </Card>
        </div>
      )}

      {showImport && (
        <CsvImportModal
          title="Import Courses (CSV / Excel)"
          endpoint="/imports/courses"
          templateHint="code, title, section, credits, semester, departmentCode, staffNumber"
          onClose={() => setShowImport(false)}
          onSuccess={() => void queryClient.invalidateQueries({ queryKey: ['admin-courses'] })}
        />
      )}
    </DashboardShell>
  );
}
