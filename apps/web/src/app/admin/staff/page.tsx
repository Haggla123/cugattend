'use client';

import { Fragment, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Search, UserPlus, RefreshCw, Shield, Upload } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { DashboardShell, getAdminNav } from '@/components/layout/dashboard-shell';
import { CsvImportModal } from '@/components/admin/csv-import-modal';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ErrorBanner, LoadingState } from '@/components/ui/states';

type StaffRow = { id: string; fullName: string; email: string; staffNumber: string | null; status: string; role: { name: string }; invitationStatus: string; latestInvitation?: { expiresAt: string; deliveryStatus: string } | null; courses: Array<{ code: string }> };
type StaffPageData = { items: StaffRow[]; total: number; summary: { totalStaff: number; activeStaff: number; pendingInvitations: number; expiredInvitations: number } };
type Meta = { roles: Array<{ id: string; name: string; assignable: boolean }>; departments: Array<{ id: string; name: string; code: string }>; courses: Array<{ id: string; code: string; title: string }>; mailStatus: { configured: boolean } };
type IctOverview = { kpis: { pendingReplacementsCount: number } };
type StaffActionResponse = { activationLink?: string; resetLink?: string; deliveryMessage?: string };
type ActivityRow = { id: string; action: string; createdAt: string; actor?: { email: string } | null };

export default function StaffAccountsPage() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [staffNumber, setStaffNumber] = useState('');
  const [roleId, setRoleId] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [courseIds, setCourseIds] = useState<string[]>([]);
  const [activityId, setActivityId] = useState('');
  const overview = useQuery({ queryKey: ['ict-overview', user?.id], queryFn: () => apiFetch<IctOverview>('/reports/ict-overview') });
  const metaQuery = useQuery({ queryKey: ['staff-meta'], queryFn: () => apiFetch<Meta>('/staff/meta') });
  const staffQuery = useQuery({ queryKey: ['staff-list', user?.id], queryFn: () => apiFetch<StaffPageData>('/staff?take=300') });
  const activityQuery = useQuery({ queryKey: ['staff-activity', activityId], queryFn: () => apiFetch<ActivityRow[]>(`/staff/${activityId}/activity`), enabled: Boolean(activityId) });
  const create = useMutation({
    mutationFn: () => apiFetch<{ staff: StaffRow; invitation: { emailDelivered: boolean; activationLink?: string; deliveryMessage: string } }>('/staff', { method: 'POST', body: JSON.stringify({ fullName: name, email, staffNumber, role: metaQuery.data?.roles.find((r) => r.id === roleId)?.name, departmentId: departmentId || undefined, courseIds }) }),
    onSuccess: async (result) => { setNotice(result.invitation.activationLink ? `Account created. Email was not sent; share this activation link through an approved channel: ${result.invitation.activationLink}` : result.invitation.deliveryMessage); setShowCreate(false); setName(''); setEmail(''); setStaffNumber(''); setCourseIds([]); await qc.invalidateQueries({ queryKey: ['staff-list'] }); },
    onError: (e) => setError((e as Error).message),
  });
  const action = useMutation({
    mutationFn: ({ id, path }: { id: string; path: string }) => apiFetch<StaffActionResponse>(`/staff/${id}/${path}`, { method: 'POST', body: '{}' }),
    onSuccess: async (result) => { setNotice(result.activationLink ? `Invitation ready to share: ${result.activationLink}` : result.resetLink ? `Reset link ready to share: ${result.resetLink}` : result.deliveryMessage ?? 'Account updated.'); await qc.invalidateQueries({ queryKey: ['staff-list'] }); },
    onError: (e) => setError((e as Error).message),
  });
  const items = useMemo(() => (staffQuery.data?.items ?? []).filter((s) => `${s.fullName} ${s.email} ${s.staffNumber ?? ''}`.toLowerCase().includes(search.toLowerCase())), [staffQuery.data, search]);

  return <DashboardShell portalLabel="ICT Directorate" allowedRoles={['ICT_ADMIN', 'ADMIN']} navItems={getAdminNav(overview.data?.kpis?.pendingReplacementsCount ?? 0)} pageTitle="Staff Accounts" pageSubtitle="Provision staff, manage access and track activation" headerActions={<><Button variant="secondary" onClick={() => setShowImport(true)}><Upload className="h-4 w-4"/>Import CSV / Excel</Button><Button onClick={() => { setError(''); setNotice(''); setShowCreate(true); }}><UserPlus className="h-4 w-4"/>Add staff member</Button></>}>
    {error && <ErrorBanner message={error}/>}{notice && <div className="rounded-md border border-[#F3E3AA] bg-[#FFF8E1] px-4 py-3 text-sm text-[#664400] break-words">{notice}</div>}
    {staffQuery.data && <div className="grid grid-cols-2 lg:grid-cols-4 border border-[#D8DEE8] bg-white divide-x divide-y lg:divide-y-0 divide-[#E2E8F0]">{[['Total staff', staffQuery.data.summary.totalStaff], ['Active accounts', staffQuery.data.summary.activeStaff], ['Invitations pending', staffQuery.data.summary.pendingInvitations], ['Invitations expired', staffQuery.data.summary.expiredInvitations]].map(([label, value]) => <div key={label} className="px-5 py-4"><p className="text-xs font-medium text-[#64748B]">{label}</p><p className="mt-1 text-2xl font-semibold tabular-nums text-[#176B3A]">{value}</p></div>)}</div>}
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E8F0] px-4 py-3"><div className="flex items-center gap-2"><Shield className="h-4 w-4 text-[#B6191A]"/><h2 className="font-semibold text-[#176B3A]">Institutional staff directory</h2></div><label className="relative"><Search className="absolute left-3 top-2.5 h-4 w-4 text-[#64748B]"/><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, email or staff ID" className="h-9 w-64 max-w-full border border-[#CBD5E1] bg-white pl-9 pr-3 text-sm outline-none focus:border-[#176B3A]"/></label></div>
      {staffQuery.isLoading ? (
        <LoadingState label="Loading staff accounts..." />
      ) : staffQuery.error ? (
        <div className="p-4"><ErrorBanner message={(staffQuery.error as Error).message} /></div>
      ) : items.length === 0 ? (
        <p className="p-8 text-center text-sm text-[#64748B]">No staff accounts match this search.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] text-left text-sm">
            <thead className="bg-[#F1F4F8] text-[11px] uppercase tracking-wide text-[#475569]">
              <tr>{['Staff member', 'Staff ID', 'Role', 'Courses', 'Account', 'Invitation', 'Actions'].map((h) => <th key={h} className="px-4 py-3 font-semibold">{h}</th>)}</tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0]">
              {items.map((s) => (
                <Fragment key={s.id}>
                  <tr className="hover:bg-[#F8FAFC]">
                    <td className="px-4 py-3"><p className="font-semibold text-[#0F172A]">{s.fullName}</p><p className="text-xs text-[#64748B]">{s.email}</p></td>
                    <td className="px-4 py-3 font-mono text-xs text-[#176B3A]">{s.staffNumber ?? '—'}</td>
                    <td className="px-4 py-3"><Badge variant={s.role.name.includes('ADMIN') ? 'navy' : 'info'}>{s.role.name}</Badge></td>
                    <td className="px-4 py-3 text-[#475569]">{s.courses.map((c) => c.code).join(', ') || '—'}</td>
                    <td className="px-4 py-3"><Badge variant={s.status === 'ACTIVE' ? 'success' : s.status === 'PENDING_ACTIVATION' ? 'warning' : 'danger'}>{s.status.replace('_', ' ')}</Badge></td>
                    <td className="px-4 py-3"><Badge variant={s.invitationStatus === 'COMPLETED' ? 'success' : s.invitationStatus === 'PENDING' ? 'warning' : 'neutral'}>{s.invitationStatus}</Badge></td>
                    <td className="px-4 py-3"><div className="flex flex-wrap gap-1.5">
                      {s.invitationStatus !== 'COMPLETED' && s.status !== 'DISABLED' && <Button size="sm" variant="secondary" loading={action.isPending} onClick={() => { setError(''); setNotice(''); action.mutate({ id: s.id, path: 'invitations' }); }}><RefreshCw className="h-3.5 w-3.5" />Invite</Button>}
                      {s.status === 'SUSPENDED' && <Button size="sm" variant="success" onClick={() => action.mutate({ id: s.id, path: 'reactivate' })}>Reactivate</Button>}
                      {s.status === 'ACTIVE' && <Button size="sm" variant="secondary" onClick={() => { if (window.confirm(`Suspend ${s.fullName}?`)) action.mutate({ id: s.id, path: 'suspend' }); }}>Suspend</Button>}
                      {s.status !== 'DISABLED' && s.status !== 'ACTIVE' && <Button size="sm" variant="danger" onClick={() => { if (window.confirm(`Deactivate ${s.fullName}?`)) action.mutate({ id: s.id, path: 'deactivate' }); }}>Deactivate</Button>}
                      {s.status === 'ACTIVE' && <Button size="sm" variant="outline" onClick={() => action.mutate({ id: s.id, path: 'password-reset' })}>Reset password</Button>}
                      <Button size="sm" variant="ghost" onClick={() => setActivityId(activityId === s.id ? '' : s.id)}>Activity</Button>
                    </div></td>
                  </tr>
                  {activityId === s.id && <tr><td colSpan={7} className="bg-[#F8FAFC] px-4 py-3"><div className="text-xs"><p className="mb-2 font-semibold text-[#176B3A]">Recent account activity</p>{activityQuery.isLoading ? 'Loading activity…' : (activityQuery.data ?? []).slice(0, 6).map((row) => <p key={row.id} className="border-t border-[#E2E8F0] py-1.5"><span className="font-mono text-[#64748B]">{new Date(row.createdAt).toLocaleString()}</span> · {row.action} · {row.actor?.email ?? 'System'}</p>)}</div></td></tr>}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
    {showCreate && <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4"><Card className="max-h-[90vh] w-full max-w-2xl overflow-y-auto p-6"><h2 className="text-lg font-semibold text-[#176B3A]">Provision staff account</h2><p className="mt-1 text-sm text-[#64748B]">The staff member will set their password through a single-use invitation.</p><form className="mt-5 grid gap-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); create.mutate(); }}><label className="grid gap-1 text-sm font-medium">Full name<input required value={name} onChange={(e) => setName(e.target.value)} className="h-10 border border-[#CBD5E1] px-3"/></label><label className="grid gap-1 text-sm font-medium">Institutional email<input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="h-10 border border-[#CBD5E1] px-3"/></label><label className="grid gap-1 text-sm font-medium">Staff ID<input required value={staffNumber} onChange={(e) => setStaffNumber(e.target.value)} className="h-10 border border-[#CBD5E1] px-3 font-mono"/></label><label className="grid gap-1 text-sm font-medium">Role<select required value={roleId} onChange={(e) => setRoleId(e.target.value)} className="h-10 border border-[#CBD5E1] bg-white px-3"><option value="">Choose role</option>{(metaQuery.data?.roles ?? []).filter((r) => r.assignable && r.name !== 'STUDENT').map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></label><label className="grid gap-1 text-sm font-medium">Department<select value={departmentId} onChange={(e) => setDepartmentId(e.target.value)} className="h-10 border border-[#CBD5E1] bg-white px-3"><option value="">No department</option>{(metaQuery.data?.departments ?? []).map((d) => <option key={d.id} value={d.id}>{d.name} ({d.code})</option>)}</select></label><label className="grid gap-1 text-sm font-medium">Assigned courses<select multiple value={courseIds} onChange={(e) => setCourseIds(Array.from(e.target.selectedOptions, (o) => o.value))} className="h-24 border border-[#CBD5E1] bg-white px-3">{(metaQuery.data?.courses ?? []).map((c) => <option key={c.id} value={c.id}>{c.code} · {c.title}</option>)}</select></label><div className="flex justify-end gap-2 sm:col-span-2"><Button variant="secondary" onClick={() => setShowCreate(false)}>Cancel</Button><Button type="submit" loading={create.isPending}>Create &amp; invite</Button></div></form></Card></div>}
    {showImport && <CsvImportModal title="Import staff accounts" endpoint="/imports/staff" templateHint="staffId, fullName, email, role, title, departmentCode, courses" onClose={() => setShowImport(false)} onSuccess={() => qc.invalidateQueries({ queryKey: ['staff-list'] })}/>}
  </DashboardShell>;
}
