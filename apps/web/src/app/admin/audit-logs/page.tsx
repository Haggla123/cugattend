'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { apiDownloadCsv, apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useIctOverview } from '@/lib/admin-hooks';
import { DashboardShell, getAdminNav } from '@/components/layout/dashboard-shell';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ErrorBanner, LoadingState } from '@/components/ui/states';

interface AuditRow {
  id: string;
  action: string;
  entityType: string;
  entityId?: string | null;
  ipAddress?: string | null;
  createdAt: string;
  actor?: { email: string } | null;
  metadata?: Record<string, unknown> | null;
}

export default function AdminAuditLogsPage() {
  const { user } = useAuth();
  const overview = useIctOverview();
  const [actionFilter, setActionFilter] = useState('');

  const query = useQuery({
    queryKey: ['admin-audit-logs', actionFilter, user?.id],
    queryFn: () => {
      const qs = new URLSearchParams({ take: '200' });
      if (actionFilter.trim()) qs.set('action', actionFilter.trim());
      return apiFetch<{ items: AuditRow[]; total: number }>(`/audit-logs?${qs.toString()}`);
    },
    enabled: Boolean(user),
  });

  return (
    <DashboardShell
      portalLabel="ICT Directorate"
      allowedRoles={['ICT_ADMIN', 'ADMIN']}
      navItems={getAdminNav(overview.data?.kpis.pendingReplacementsCount ?? 0)}
      pageTitle="Security Audit Logs"
      pageSubtitle="Append-only trail of device bindings, revocations, check-ins, overrides, and policy updates"
      headerActions={
        <Button
          variant="secondary"
          onClick={() => void apiDownloadCsv('/audit-logs/export', 'cug-security-audit.csv')}
        >
          <Download className="h-4 w-4" />
          Export Audit CSV
        </Button>
      }
    >
      <div className="flex items-center gap-3">
        <input
          type="search"
          value={actionFilter}
          onChange={(e) => setActionFilter(e.target.value)}
          placeholder="Filter by action (e.g. device., attendance., session.)..."
          className="w-full max-w-md min-h-[42px] px-3.5 rounded-[8px] border border-[#C4C6CF] bg-white text-[14px]"
        />
      </div>

      {query.isLoading ? (
        <LoadingState label="Loading security audit logs..." />
      ) : query.error ? (
        <ErrorBanner message={(query.error as Error).message} />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead className="bg-[#EEF2F7] border-b border-[#CBD5E1]">
                <tr>
                  <th className="px-6 py-3 text-[12px] font-bold uppercase tracking-wide text-[#176B3A]">
                    Timestamp
                  </th>
                  <th className="px-6 py-3 text-[12px] font-bold uppercase tracking-wide text-[#176B3A]">Actor</th>
                  <th className="px-6 py-3 text-[12px] font-bold uppercase tracking-wide text-[#176B3A]">Event</th>
                  <th className="px-6 py-3 text-[12px] font-bold uppercase tracking-wide text-[#176B3A]">Target</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {(query.data?.items ?? []).map((row) => (
                  <tr key={row.id} className="hover:bg-[#F8FAFC] transition-colors">
                    <td className="px-6 py-3.5 font-mono text-[12px] text-[#44474E] tabular-nums whitespace-nowrap">
                      {new Date(row.createdAt).toLocaleString('en-GH')}
                    </td>
                    <td className="px-6 py-3.5 text-[13px] text-[#1B1B1E]">
                      {row.actor?.email ?? 'System'}
                    </td>
                    <td className="px-6 py-3.5 font-mono text-[12px] text-[#176B3A]">
                      {row.action}
                    </td>
                    <td className="px-6 py-3.5 text-[12px] text-[#44474E]">
                      <span className="font-mono">{row.entityType}</span>
                      {row.entityId ? ` · ${row.entityId.slice(0, 8)}` : ''}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </DashboardShell>
  );
}
