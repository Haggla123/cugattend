'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Save } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useIctOverview } from '@/lib/admin-hooks';
import { DashboardShell, getAdminNav } from '@/components/layout/dashboard-shell';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ErrorBanner, LoadingState, SuccessBanner } from '@/components/ui/states';

interface SettingsDto {
  defaultQrRefreshSeconds: number;
  defaultGeoRadiusMeters: number;
  defaultLateAfterMinutes: number;
  semesterReplacementLimit: number;
  enforceWebAuthnPasskey: boolean;
  examEligibilityThresholdPct: number;
  activeSemester: string;
}

export default function AdminSettingsPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const overview = useIctOverview();

  const query = useQuery({
    queryKey: ['system-settings', user?.id],
    queryFn: () => apiFetch<SettingsDto>('/settings'),
    enabled: Boolean(user),
  });

  const [draft, setDraft] = useState<Partial<SettingsDto>>({});
  const [savedBanner, setSavedBanner] = useState(false);

  const qrInterval = draft.defaultQrRefreshSeconds ?? query.data?.defaultQrRefreshSeconds ?? 30;
  const geoRadius = draft.defaultGeoRadiusMeters ?? query.data?.defaultGeoRadiusMeters ?? 45;
  const lateMinutes = draft.defaultLateAfterMinutes ?? query.data?.defaultLateAfterMinutes ?? 15;
  const repLimit = draft.semesterReplacementLimit ?? query.data?.semesterReplacementLimit ?? 2;
  const enforcePasskey = draft.enforceWebAuthnPasskey ?? query.data?.enforceWebAuthnPasskey ?? true;
  const examThreshold =
    draft.examEligibilityThresholdPct ?? query.data?.examEligibilityThresholdPct ?? 75;
  const activeSemester =
    draft.activeSemester ?? query.data?.activeSemester ?? '2026/2027-SEM1';

  const saveMutation = useMutation({
    mutationFn: () =>
      apiFetch('/settings', {
        method: 'PATCH',
        body: JSON.stringify({
          defaultQrRefreshSeconds: qrInterval,
          defaultGeoRadiusMeters: geoRadius,
          defaultLateAfterMinutes: lateMinutes,
          semesterReplacementLimit: repLimit,
          enforceWebAuthnPasskey: enforcePasskey,
          examEligibilityThresholdPct: examThreshold,
          activeSemester: activeSemester.trim(),
        }),
      }),
    onSuccess: async () => {
      setSavedBanner(true);
      setDraft({});
      await queryClient.invalidateQueries({ queryKey: ['system-settings'] });
    },
  });

  return (
    <DashboardShell
      portalLabel="ICT Directorate"
      allowedRoles={['ICT_ADMIN', 'ADMIN']}
      navItems={getAdminNav(overview.data?.kpis.pendingReplacementsCount ?? 0)}
      pageTitle="System Settings"
      pageSubtitle="Global security, geofence, and device policy configuration"
      headerActions={
        <Button loading={saveMutation.isPending} onClick={() => saveMutation.mutate()}>
          <Save className="h-4 w-4" />
          Save Policy Changes
        </Button>
      }
    >
      {query.isLoading ? (
        <LoadingState label="Loading system settings..." />
      ) : query.error ? (
        <ErrorBanner message={(query.error as Error).message} />
      ) : (
        <div className="max-w-3xl space-y-4">
          {savedBanner && (
            <SuccessBanner
              title="Policy Changes Saved"
              message="Global CUG Attend defaults have been persisted to PostgreSQL and logged in the audit trail."
            />
          )}
          {saveMutation.error && (
            <ErrorBanner message={(saveMutation.error as Error).message} />
          )}

          <Card className="p-6 rounded-[16px] divide-y divide-[#C4C6CF]">
            <div className="py-4 flex items-center justify-between gap-4">
              <div>
                <p className="text-[14px] font-semibold text-[#1B1B1E]">
                  Default QR Rotation Interval
                </p>
                <p className="text-[12px] text-[#44474E]">
                  Applied to all newly created lecture attendance sessions.
                </p>
              </div>
              <select
                value={qrInterval}
                onChange={(e) =>
                  setDraft((p) => ({ ...p, defaultQrRefreshSeconds: Number(e.target.value) }))
                }
                className="min-h-[40px] px-3 rounded-[8px] border border-[#C4C6CF] font-mono text-[12px]"
              >
                <option value={15}>15 seconds</option>
                <option value={30}>30 seconds</option>
                <option value={60}>60 seconds</option>
              </select>
            </div>

            <div className="py-4 flex items-center justify-between gap-4">
              <div>
                <p className="text-[14px] font-semibold text-[#1B1B1E]">
                  Default Venue Geofence Radius
                </p>
                <p className="text-[12px] text-[#44474E]">
                  Configurable default boundary when adding new campus lecture halls.
                </p>
              </div>
              <select
                value={geoRadius}
                onChange={(e) =>
                  setDraft((p) => ({ ...p, defaultGeoRadiusMeters: Number(e.target.value) }))
                }
                className="min-h-[40px] px-3 rounded-[8px] border border-[#C4C6CF] font-mono text-[12px]"
              >
                <option value={30}>30 meters</option>
                <option value={45}>45 meters</option>
                <option value={60}>60 meters</option>
                <option value={100}>100 meters</option>
              </select>
            </div>

            <div className="py-4 flex items-center justify-between gap-4">
              <div>
                <p className="text-[14px] font-semibold text-[#1B1B1E]">
                  Default Late Arrival Threshold
                </p>
                <p className="text-[12px] text-[#44474E]">
                  Configurable grace window before check-ins are marked Late.
                </p>
              </div>
              <select
                value={lateMinutes}
                onChange={(e) =>
                  setDraft((p) => ({ ...p, defaultLateAfterMinutes: Number(e.target.value) }))
                }
                className="min-h-[40px] px-3 rounded-[8px] border border-[#C4C6CF] font-mono text-[12px]"
              >
                <option value={10}>10 minutes</option>
                <option value={15}>15 minutes</option>
                <option value={20}>20 minutes</option>
                <option value={30}>30 minutes</option>
              </select>
            </div>

            <div className="py-4 flex items-center justify-between gap-4">
              <div>
                <p className="text-[14px] font-semibold text-[#1B1B1E]">
                  Semester Device Replacement Limit
                </p>
                <p className="text-[12px] text-[#44474E]">
                  Configurable maximum normal replacement approvals per student each semester.
                </p>
              </div>
              <select
                value={repLimit}
                onChange={(e) =>
                  setDraft((p) => ({ ...p, semesterReplacementLimit: Number(e.target.value) }))
                }
                className="min-h-[40px] px-3 rounded-[8px] border border-[#C4C6CF] font-mono text-[12px]"
              >
                <option value={1}>1 per semester</option>
                <option value={2}>2 per semester</option>
                <option value={3}>3 per semester</option>
                <option value={5}>5 per semester</option>
              </select>
            </div>

            <div className="py-4 flex items-center justify-between gap-4">
              <div>
                <p className="text-[14px] font-semibold text-[#1B1B1E]">
                  Exam Eligibility Threshold
                </p>
                <p className="text-[12px] text-[#44474E]">
                  Minimum course attendance percentage for exam eligibility alerts.
                </p>
              </div>
              <select
                value={examThreshold}
                onChange={(e) =>
                  setDraft((p) => ({
                    ...p,
                    examEligibilityThresholdPct: Number(e.target.value),
                  }))
                }
                className="min-h-[40px] px-3 rounded-[8px] border border-[#C4C6CF] font-mono text-[12px]"
              >
                <option value={70}>70%</option>
                <option value={75}>75%</option>
                <option value={80}>80%</option>
              </select>
            </div>

            <div className="py-4 flex items-center justify-between gap-4">
              <div>
                <p className="text-[14px] font-semibold text-[#1B1B1E]">Active Semester</p>
                <p className="text-[12px] text-[#44474E]">
                  Default academic semester used for course registration &amp; new sessions.
                </p>
              </div>
              <input
                type="text"
                value={activeSemester}
                onChange={(e) => setDraft((p) => ({ ...p, activeSemester: e.target.value }))}
                className="min-h-[40px] px-3 rounded-[8px] border border-[#C4C6CF] font-mono text-[12px] w-44"
              />
            </div>

            <label className="py-4 flex items-center justify-between gap-4 cursor-pointer">
              <div>
                <p className="text-[14px] font-semibold text-[#1B1B1E]">
                  Enforce WebAuthn Passkey Verification
                </p>
                <p className="text-[12px] text-[#44474E]">
                  Require registered smartphone passkey authentication on every check-in.
                </p>
              </div>
              <input
                type="checkbox"
                checked={enforcePasskey}
                onChange={(e) =>
                  setDraft((p) => ({ ...p, enforceWebAuthnPasskey: e.target.checked }))
                }
                className="w-5 h-5 rounded text-[#176B3A]"
              />
            </label>
          </Card>
        </div>
      )}
    </DashboardShell>
  );
}
