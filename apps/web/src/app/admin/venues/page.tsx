'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Edit3, MapPinPlus, X } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useIctOverview } from '@/lib/admin-hooks';
import { DashboardShell, getAdminNav } from '@/components/layout/dashboard-shell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ErrorBanner, LoadingState } from '@/components/ui/states';

interface VenueRow {
  id: string;
  name: string;
  roomNumber?: string | null;
  capacity?: number | null;
  latitude?: number | null;
  longitude?: number | null;
  geoRadiusMeters?: number | null;
  calibrationStatus: string;
  campus: { id: string; name: string; code: string };
}

interface CampusItem {
  id: string;
  name: string;
  code: string;
}

export default function AdminVenuesPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const overview = useIctOverview();
  const [editing, setEditing] = useState<VenueRow | null>(null);
  const [creating, setCreating] = useState(false);

  const [campusId, setCampusId] = useState('');
  const [name, setName] = useState('');
  const [roomNumber, setRoomNumber] = useState('');
  const [capacity, setCapacity] = useState(120);
  const [latitude, setLatitude] = useState('7.3491');
  const [longitude, setLongitude] = useState('-2.3451');
  const [radius, setRadius] = useState(45);
  const [calibrationStatus, setCalibrationStatus] = useState('CALIBRATED');
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const query = useQuery({
    queryKey: ['admin-venues', user?.id],
    queryFn: () => apiFetch<VenueRow[]>('/venues'),
    enabled: Boolean(user),
  });

  const campusesQuery = useQuery({
    queryKey: ['campuses'],
    queryFn: () => apiFetch<CampusItem[]>('/campuses'),
    enabled: Boolean(user),
  });

  const saveMutation = useMutation({
    mutationFn: async () => {
      const payload = {
        name: name.trim(),
        roomNumber: roomNumber.trim() || undefined,
        capacity,
        latitude: Number(latitude),
        longitude: Number(longitude),
        geoRadiusMeters: radius,
        calibrationStatus,
      };
      if (editing) {
        return apiFetch(`/venues/${editing.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
      }
      return apiFetch('/venues', {
        method: 'POST',
        body: JSON.stringify({
          ...payload,
          campusId: campusId || campusesQuery.data?.[0]?.id,
        }),
      });
    },
    onSuccess: async () => {
      setEditing(null);
      setCreating(false);
      await queryClient.invalidateQueries({ queryKey: ['admin-venues'] });
    },
    onError: (err) => setErrMsg((err as Error).message),
  });

  function openEdit(v: VenueRow) {
    setErrMsg(null);
    setEditing(v);
    setCreating(false);
    setName(v.name);
    setRoomNumber(v.roomNumber ?? '');
    setCapacity(v.capacity ?? 120);
    setLatitude(String(v.latitude ?? 7.3491));
    setLongitude(String(v.longitude ?? -2.3451));
    setRadius(v.geoRadiusMeters ?? 45);
    setCalibrationStatus(v.calibrationStatus);
  }

  return (
    <DashboardShell
      portalLabel="ICT Directorate"
      allowedRoles={['ICT_ADMIN', 'ADMIN']}
      navItems={getAdminNav(overview.data?.kpis.pendingReplacementsCount ?? 0)}
      pageTitle="Venue & Geofence Management"
      pageSubtitle="Configurable campus geofence zones (Demo coordinates must be calibrated on site)"
      headerActions={
        <Button
          onClick={() => {
            setErrMsg(null);
            setEditing(null);
            setCreating(true);
            setName('');
            setRoomNumber('');
            setCapacity(120);
            setRadius(45);
            setCalibrationStatus('DEMO_PLACEHOLDER');
          }}
        >
          <MapPinPlus className="h-4 w-4" />
          Add Campus Venue
        </Button>
      }
    >
      {query.isLoading ? (
        <LoadingState label="Loading campus venues..." />
      ) : query.error ? (
        <ErrorBanner message={(query.error as Error).message} />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead className="bg-[#EEF2F7] border-b border-[#CBD5E1]">
                <tr>
                  <th className="px-6 py-3 text-[12px] font-bold uppercase tracking-wide text-[#0F274A]">
                    Venue Name
                  </th>
                  <th className="px-6 py-3 text-[12px] font-bold uppercase tracking-wide text-[#0F274A]">
                    GPS Coordinates
                  </th>
                  <th className="px-6 py-3 text-[12px] font-bold uppercase tracking-wide text-[#0F274A]">
                    Geofence Radius
                  </th>
                  <th className="px-6 py-3 text-[12px] font-bold uppercase tracking-wide text-[#0F274A]">
                    Capacity
                  </th>
                  <th className="px-6 py-3 text-[12px] font-bold uppercase tracking-wide text-[#0F274A]">
                    Calibration
                  </th>
                  <th className="px-6 py-3 text-[12px] font-bold uppercase tracking-wide text-[#0F274A]">
                    Action
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {(query.data ?? []).map((v) => (
                  <tr key={v.id} className="hover:bg-[#F8FAFC] transition-colors">
                    <td className="px-6 py-4 text-[14px] font-semibold text-[#1B1B1E]">
                      {v.name}
                    </td>
                    <td className="px-6 py-4 font-mono text-[12px] text-[#44474E] tabular-nums">
                      {v.latitude != null && v.longitude != null
                        ? `${v.latitude.toFixed(4)}, ${v.longitude.toFixed(4)}`
                        : 'Not calibrated'}
                    </td>
                    <td className="px-6 py-4 font-mono text-[12px] text-[#0F274A] tabular-nums">
                      {v.geoRadiusMeters ?? 45}m (Configurable)
                    </td>
                    <td className="px-6 py-4 font-mono text-[12px] tabular-nums">
                      {v.capacity ?? '—'}
                    </td>
                    <td className="px-6 py-4">
                      <Badge
                        variant={
                          v.calibrationStatus === 'CALIBRATED' ? 'success' : 'warning'
                        }
                      >
                        {v.calibrationStatus === 'CALIBRATED'
                          ? 'Calibrated'
                          : 'Demo Placeholder'}
                      </Badge>
                    </td>
                    <td className="px-6 py-4">
                      <Button variant="secondary" size="sm" onClick={() => openEdit(v)}>
                        <Edit3 className="h-3.5 w-3.5" />
                        Calibrate
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {(creating || editing) && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <Card className="w-full max-w-md p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-headline text-[18px] font-semibold">
                {editing ? `Calibrate ${editing.name}` : 'Add Campus Venue'}
              </h2>
              <button
                type="button"
                onClick={() => {
                  setCreating(false);
                  setEditing(null);
                }}
                className="p-1 rounded hover:bg-[#F5F3F6]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {errMsg && <ErrorBanner message={errMsg} />}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                saveMutation.mutate();
              }}
              className="space-y-3"
            >
              {creating && (
                <label className="flex flex-col gap-1">
                  <span className="text-[12px] font-semibold">Campus</span>
                  <select
                    value={campusId || campusesQuery.data?.[0]?.id || ''}
                    onChange={(e) => setCampusId(e.target.value)}
                    className="min-h-[42px] rounded-[8px] border border-[#C4C6CF] px-3 text-[13px]"
                  >
                    {(campusesQuery.data ?? []).map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label className="flex flex-col gap-1">
                <span className="text-[12px] font-semibold">Venue Name</span>
                <input
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="min-h-[42px] rounded-[8px] border border-[#C4C6CF] px-3 text-[14px]"
                />
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label className="flex flex-col gap-1">
                  <span className="text-[12px] font-semibold">Latitude</span>
                  <input
                    required
                    value={latitude}
                    onChange={(e) => setLatitude(e.target.value)}
                    className="min-h-[42px] rounded-[8px] border border-[#C4C6CF] px-3 font-mono text-[13px]"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-[12px] font-semibold">Longitude</span>
                  <input
                    required
                    value={longitude}
                    onChange={(e) => setLongitude(e.target.value)}
                    className="min-h-[42px] rounded-[8px] border border-[#C4C6CF] px-3 font-mono text-[13px]"
                  />
                </label>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <label className="flex flex-col gap-1">
                  <span className="text-[12px] font-semibold">Radius (meters)</span>
                  <input
                    type="number"
                    min={15}
                    max={500}
                    value={radius}
                    onChange={(e) => setRadius(Number(e.target.value))}
                    className="min-h-[42px] rounded-[8px] border border-[#C4C6CF] px-3 font-mono text-[13px]"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-[12px] font-semibold">Capacity</span>
                  <input
                    type="number"
                    min={1}
                    value={capacity}
                    onChange={(e) => setCapacity(Number(e.target.value))}
                    className="min-h-[42px] rounded-[8px] border border-[#C4C6CF] px-3 font-mono text-[13px]"
                  />
                </label>
              </div>
              <label className="flex flex-col gap-1">
                <span className="text-[12px] font-semibold">Calibration Status</span>
                <select
                  value={calibrationStatus}
                  onChange={(e) => setCalibrationStatus(e.target.value)}
                  className="min-h-[42px] rounded-[8px] border border-[#C4C6CF] px-3 text-[13px]"
                >
                  <option value="CALIBRATED">Calibrated on Site</option>
                  <option value="DEMO_PLACEHOLDER">Demo Placeholder</option>
                </select>
              </label>
              <div className="flex justify-end gap-2 pt-2">
                <Button
                  variant="secondary"
                  onClick={() => {
                    setCreating(false);
                    setEditing(null);
                  }}
                >
                  Cancel
                </Button>
                <Button type="submit" loading={saveMutation.isPending}>
                  Save Venue
                </Button>
              </div>
            </form>
          </Card>
        </div>
      )}
    </DashboardShell>
  );
}
