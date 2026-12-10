'use client';

import { Suspense, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { KeyRound, Search, ShieldAlert, Smartphone } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useIctOverview } from '@/lib/admin-hooks';
import { DashboardShell, getAdminNav } from '@/components/layout/dashboard-shell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState, ErrorBanner, LoadingState } from '@/components/ui/states';

interface DeviceRow {
  id: string;
  status: 'PENDING' | 'ACTIVE' | 'REVOKED' | 'REPLACED';
  deviceLabel?: string | null;
  platform?: string | null;
  backupState?: string | null;
  activatedAt?: string | null;
  createdAt: string;
  revokeReason?: string | null;
  student: {
    id: string;
    studentNumber: string;
    firstName: string;
    lastName: string;
    program?: string | null;
  };
  credential?: { lastUsedAt?: string | null } | null;
}

function AdminDevicesInner() {
  const { user } = useAuth();
  const params = useSearchParams();
  const overview = useIctOverview();
  const [search, setSearch] = useState(params.get('search') ?? '');
  const [statusFilter, setStatusFilter] = useState('ALL');

  const query = useQuery({
    queryKey: ['admin-devices', user?.id],
    queryFn: () => apiFetch<DeviceRow[]>('/devices?take=200'),
    enabled: Boolean(user),
  });

  const filtered = useMemo(() => {
    return (query.data ?? []).filter((d) => {
      if (statusFilter !== 'ALL' && d.status !== statusFilter) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        return (
          d.student.studentNumber.toLowerCase().includes(q) ||
          `${d.student.firstName} ${d.student.lastName}`.toLowerCase().includes(q) ||
          (d.deviceLabel ?? '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [query.data, search, statusFilter]);

  return (
    <DashboardShell
      portalLabel="ICT Directorate"
      allowedRoles={['ICT_ADMIN', 'ADMIN']}
      navItems={getAdminNav(overview.data?.kpis.pendingReplacementsCount ?? 0)}
      pageTitle="Device Management"
      pageSubtitle="Inspect registered WebAuthn credentials, issue initial codes, or revoke compromised devices"
      headerActions={
        <Link href="/admin/devices/register">
          <Button>
            <KeyRound className="h-4 w-4" />
            Initial Registration
          </Button>
        </Link>
      }
    >
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="relative w-full max-w-md flex items-center">
          <Search className="h-4 w-4 text-[#44474E] absolute left-3.5" aria-hidden="true" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by Student ID, name, or device label..."
            className="w-full min-h-[44px] pl-10 pr-4 rounded-[8px] bg-white border border-[#C4C6CF] text-[14px]"
          />
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {['ALL', 'ACTIVE', 'REVOKED', 'REPLACED'].map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`px-3.5 py-2 rounded-full text-[12px] font-semibold cursor-pointer ${
                statusFilter === st
                  ? 'bg-[#176B3A] text-white'
                  : 'bg-white border border-[#C4C6CF] text-[#1B1B1E]'
              }`}
            >
              {st}
            </button>
          ))}
        </div>
      </div>

      {query.isLoading ? (
        <LoadingState label="Loading registered devices..." />
      ) : query.error ? (
        <ErrorBanner message={(query.error as Error).message} />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={<Smartphone className="h-6 w-6" />}
          title="No matching devices"
          description="Try another search query or issue an initial device registration authorisation."
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filtered.map((dev) => (
            <Card key={dev.id} className="p-5 flex flex-col justify-between gap-4 border-t-[3px] border-t-[#176B3A]">
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <span className="font-mono text-[12px] text-[#176B3A]">
                      {dev.student.studentNumber}
                    </span>
                    <h2 className="text-[17px] font-semibold text-[#1B1B1E]">
                      {dev.student.firstName} {dev.student.lastName}
                    </h2>
                    <p className="text-[13px] text-[#44474E]">
                      {dev.deviceLabel ?? `Primary Smartphone (${dev.student.firstName})`} ·{' '}
                      {dev.platform ?? 'Smartphone'}
                    </p>
                  </div>
                  <Badge
                    variant={
                      dev.status === 'ACTIVE'
                        ? 'success'
                        : dev.status === 'REVOKED'
                          ? 'danger'
                          : 'neutral'
                    }
                  >
                    {dev.status}
                  </Badge>
                </div>

                <div className="text-[12px] text-[#44474E] space-y-0.5 pt-2 border-t border-[#C4C6CF]">
                  <p>
                    Registered:{' '}
                    <span className="font-mono">
                      {new Date(dev.activatedAt ?? dev.createdAt).toLocaleDateString('en-GH')}
                    </span>
                  </p>
                  <p>
                    Last Auth:{' '}
                    <span className="font-mono">
                      {dev.credential?.lastUsedAt
                        ? new Date(dev.credential.lastUsedAt).toLocaleString('en-GH')
                        : 'Never'}
                    </span>
                  </p>
                  {dev.revokeReason && (
                    <p className="text-[#B6191A]">Revoke Reason: {dev.revokeReason}</p>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
                <Link
                  href={`/admin/devices/register?student=${encodeURIComponent(dev.student.studentNumber)}`}
                >
                  <Button variant="secondary" size="sm">
                    Issue New Auth Code
                  </Button>
                </Link>
                {dev.status === 'ACTIVE' && (
                  <Link href={`/admin/devices/revoke?deviceId=${dev.id}`}>
                    <Button variant="outline" size="sm">
                      <ShieldAlert className="h-3.5 w-3.5" />
                      Emergency Revoke
                    </Button>
                  </Link>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}
    </DashboardShell>
  );
}

export default function AdminDevicesPage() {
  return (
    <Suspense fallback={<LoadingState label="Loading device registry..." />}>
      <AdminDevicesInner />
    </Suspense>
  );
}
