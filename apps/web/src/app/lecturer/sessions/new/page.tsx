'use client';

import { Suspense, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { useMutation, useQuery } from '@tanstack/react-query';
import { ArrowLeft, ArrowRight, CheckCircle2, MapPin, QrCode } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useLecturerOverview } from '@/lib/lecturer-hooks';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ErrorBanner, LoadingState } from '@/components/ui/states';

interface VenueItem {
  id: string;
  name: string;
  roomNumber?: string | null;
  capacity?: number | null;
  geoRadiusMeters?: number | null;
  calibrationStatus?: string;
  campus?: { name: string } | null;
}

function CreateSessionWizard() {
  const router = useRouter();
  const params = useSearchParams();
  const { user, loading: authLoading } = useAuth();
  const overview = useLecturerOverview();

  const venuesQuery = useQuery({
    queryKey: ['venues'],
    queryFn: () => apiFetch<VenueItem[]>('/venues'),
    enabled: Boolean(user),
  });

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [courseId, setCourseId] = useState(params.get('courseId') ?? '');
  const [title, setTitle] = useState('Week 9: Lecture Attendance');
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [startTime, setStartTime] = useState(() => {
    const d = new Date();
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  });
  const [durationMinutes, setDurationMinutes] = useState(30);
  const [venueId, setVenueId] = useState('');
  const [qrRefreshSeconds, setQrRefreshSeconds] = useState(30);
  const [lateAfterMinutes, setLateAfterMinutes] = useState(15);
  const [requirePasskey, setRequirePasskey] = useState(true);
  const [requireLocation, setRequireLocation] = useState(true);
  const [requireSelfie, setRequireSelfie] = useState(true);
  const [allowManualVerification, setAllowManualVerification] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const effectiveCourseId = courseId || overview.data?.courses[0]?.id || '';
  const effectiveVenueId = venueId || venuesQuery.data?.[0]?.id || '';

  const launchMutation = useMutation({
    mutationFn: async () => {
      const start = new Date(`${date}T${startTime}:00`);
      const end = new Date(start.getTime() + durationMinutes * 60_000);
      const created = await apiFetch<{ id: string }>('/sessions', {
        method: 'POST',
        body: JSON.stringify({
          courseId: effectiveCourseId,
          venueId: effectiveVenueId || undefined,
          title: title.trim() || 'Lecture Session',
          scheduledStart: start.toISOString(),
          scheduledEnd: end.toISOString(),
          qrRefreshSeconds,
          lateAfterMinutes,
          requirePasskey,
          requireLocation,
          requireSelfie,
          allowManualVerification,
          openImmediately: true,
        }),
      });
      await apiFetch(`/sessions/${created.id}/qr`, {
        method: 'POST',
        body: JSON.stringify({ ttlSeconds: Math.max(120, qrRefreshSeconds * 4) }),
      });
      return created;
    },
    onSuccess: (created) => {
      router.push(`/lecturer/sessions/${created.id}`);
    },
    onError: (err) => {
      setError((err as Error).message);
    },
  });

  if (authLoading || overview.isLoading || venuesQuery.isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center p-8">
        <LoadingState label="Loading session builder..." />
      </div>
    );
  }

  const selectedCourse = overview.data?.courses.find((c) => c.id === effectiveCourseId);
  const selectedVenue = venuesQuery.data?.find((v) => v.id === effectiveVenueId);

  return (
    <div className="min-h-screen flex flex-col bg-[#FAF9FC]">
      {/* Task Flow Header (Matches Stitch l4, l5, l6) */}
      <header className="bg-white border-b border-[#C4C6CF] px-4 sm:px-8 py-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Link
            href="/lecturer"
            aria-label="Back to Overview"
            className="inline-flex items-center justify-center w-9 h-9 rounded-full text-[#1B1B1E] hover:bg-[#EFEDF1]"
          >
            <ArrowLeft className="h-5 w-5" />
          </Link>
          <div>
            <h1 className="font-headline text-[18px] font-semibold text-[#1B1B1E]">
              {step === 1
                ? 'Create Attendance Session'
                : step === 2
                  ? 'Select Lecture Venue'
                  : 'Session Configuration'}
            </h1>
            <p className="text-[12px] text-[#44474E]">
              Step {step} of 3 ·{' '}
              {step === 1
                ? 'Course & Schedule'
                : step === 2
                  ? 'Venue & Geofence'
                  : 'Verification Rules'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span
            className={`px-3 py-1 rounded-full text-[11px] font-semibold ${
              step === 1
                ? 'bg-[#0F274A] text-white'
                : 'bg-[#DCFCE7] text-[#14532D]'
            }`}
          >
            1. Course
          </span>
          <span
            className={`px-3 py-1 rounded-full text-[11px] font-semibold ${
              step === 2
                ? 'bg-[#0F274A] text-white'
                : step > 2
                  ? 'bg-[#DCFCE7] text-[#14532D]'
                  : 'bg-[#EFEDF1] text-[#44474E]'
            }`}
          >
            2. Venue
          </span>
          <span
            className={`px-3 py-1 rounded-full text-[11px] font-semibold ${
              step === 3 ? 'bg-[#0F274A] text-white' : 'bg-[#EFEDF1] text-[#44474E]'
            }`}
          >
            3. Security
          </span>
        </div>
      </header>

      <main className="flex-1 p-4 sm:p-8 flex justify-center">
        <div className="w-full max-w-2xl space-y-5">
          {error && <ErrorBanner title="Cannot Launch Session" message={error} />}

          {/* Step 1: l4 Create Attendance Session */}
          {step === 1 && (
            <Card className="p-6 rounded-[16px] space-y-5">
              <div>
                <h2 className="font-headline text-[20px] font-semibold text-[#1B1B1E]">
                  Session Details
                </h2>
                <p className="text-[14px] text-[#44474E] mt-1">
                  Choose the course and lecture window for student QR check-in.
                </p>
              </div>

              <label className="flex flex-col gap-1.5">
                <span className="text-[12px] font-semibold text-[#1B1B1E]">Course</span>
                <select
                  value={effectiveCourseId}
                  onChange={(e) => setCourseId(e.target.value)}
                  className="w-full min-h-[48px] px-3.5 rounded-[8px] border border-[#C4C6CF] bg-white text-[14px]"
                >
                  {(overview.data?.courses ?? []).map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.code} — {c.title} ({c.section ?? 'Section A'} · {c.enrolledCount}{' '}
                      students)
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-1.5">
                <span className="text-[12px] font-semibold text-[#1B1B1E]">
                  Lecture Topic / Title
                </span>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full min-h-[48px] px-3.5 rounded-[8px] border border-[#C4C6CF] bg-white text-[14px]"
                />
              </label>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <label className="flex flex-col gap-1.5">
                  <span className="text-[12px] font-semibold text-[#1B1B1E]">Date</span>
                  <input
                    type="date"
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    className="w-full min-h-[48px] px-3.5 rounded-[8px] border border-[#C4C6CF] font-mono text-[13px]"
                  />
                </label>
                <label className="flex flex-col gap-1.5">
                  <span className="text-[12px] font-semibold text-[#1B1B1E]">Start Time</span>
                  <input
                    type="time"
                    value={startTime}
                    onChange={(e) => setStartTime(e.target.value)}
                    className="w-full min-h-[48px] px-3.5 rounded-[8px] border border-[#C4C6CF] font-mono text-[13px]"
                  />
                </label>
                <label className="flex flex-col gap-1.5">
                  <span className="text-[12px] font-semibold text-[#1B1B1E]">
                    Check-in Window
                  </span>
                  <select
                    value={durationMinutes}
                    onChange={(e) => setDurationMinutes(Number(e.target.value))}
                    className="w-full min-h-[48px] px-3.5 rounded-[8px] border border-[#C4C6CF] text-[14px]"
                  >
                    <option value={15}>15 minutes</option>
                    <option value={30}>30 minutes</option>
                    <option value={45}>45 minutes</option>
                    <option value={90}>90 minutes</option>
                    <option value={120}>120 minutes</option>
                  </select>
                </label>
              </div>

              <footer className="flex items-center justify-end gap-3 pt-4 border-t border-[#C4C6CF]">
                <Link href="/lecturer">
                  <Button variant="secondary">Cancel</Button>
                </Link>
                <Button onClick={() => setStep(2)} disabled={!effectiveCourseId}>
                  Continue to Venue Selection
                  <ArrowRight className="h-4 w-4" />
                </Button>
              </footer>
            </Card>
          )}

          {/* Step 2: l5 Venue Selection */}
          {step === 2 && (
            <Card className="p-6 rounded-[16px] space-y-5">
              <div>
                <h2 className="font-headline text-[20px] font-semibold text-[#1B1B1E]">
                  Campus Lecture Venues
                </h2>
                <p className="text-[14px] text-[#44474E] mt-1">
                  Select the lecture hall to enforce its configured GPS geofence boundary.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-3">
                {(venuesQuery.data ?? []).map((v) => {
                  const active = effectiveVenueId === v.id;
                  return (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => setVenueId(v.id)}
                      className={`p-4 rounded-[12px] text-left flex items-center justify-between gap-4 transition-colors cursor-pointer ${
                        active
                          ? 'border-2 border-[#0F274A] bg-[#ECF0FF]'
                          : 'border border-[#C4C6CF] bg-white hover:bg-[#F5F3F6]'
                      }`}
                    >
                      <div className="flex items-start gap-3">
                        <MapPin className="h-5 w-5 text-[#0F274A] mt-0.5 shrink-0" />
                        <div>
                          <p className="text-[15px] font-semibold text-[#1B1B1E]">
                            {v.name} {v.roomNumber ? `(${v.roomNumber})` : ''}
                          </p>
                          <p className="text-[12px] text-[#44474E]">
                            {v.campus?.name ?? 'Main Campus'} · Capacity {v.capacity ?? '—'} ·{' '}
                            <span className="font-mono">
                              {v.geoRadiusMeters ?? 45}m Geofence
                            </span>
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        {v.calibrationStatus === 'DEMO_PLACEHOLDER' && (
                          <Badge variant="warning">Demo GPS</Badge>
                        )}
                        {active && <CheckCircle2 className="h-5 w-5 text-[#0F274A]" />}
                      </div>
                    </button>
                  );
                })}
              </div>

              <footer className="flex items-center justify-end gap-3 pt-4 border-t border-[#C4C6CF]">
                <Button variant="secondary" onClick={() => setStep(1)}>
                  Back
                </Button>
                <Button onClick={() => setStep(3)}>
                  Continue to Configuration
                  <ArrowRight className="h-4 w-4" />
                </Button>
              </footer>
            </Card>
          )}

          {/* Step 3: l6 Session Configuration */}
          {step === 3 && (
            <Card className="p-6 rounded-[16px] space-y-5">
              <div>
                <h2 className="font-headline text-[20px] font-semibold text-[#1B1B1E]">
                  Verification &amp; QR Security
                </h2>
                <p className="text-[14px] text-[#44474E] mt-1">
                  {selectedCourse?.code} · {selectedVenue?.name ?? 'Main Venue'} (
                  {selectedVenue?.geoRadiusMeters ?? 45}m Geofence) · {durationMinutes} min window
                </p>
              </div>

              <div className="divide-y divide-[#C4C6CF]">
                <div className="py-4 flex items-center justify-between gap-4">
                  <div>
                    <p className="text-[14px] font-semibold text-[#1B1B1E]">
                      Dynamic QR Rotation Interval
                    </p>
                    <p className="text-[12px] text-[#44474E]">
                      Configurable interval to prevent screenshot sharing outside the hall.
                    </p>
                  </div>
                  <select
                    value={qrRefreshSeconds}
                    onChange={(e) => setQrRefreshSeconds(Number(e.target.value))}
                    className="min-h-[40px] px-3 rounded-[8px] border border-[#C4C6CF] font-mono text-[12px]"
                  >
                    <option value={15}>Every 15 seconds</option>
                    <option value={30}>Every 30 seconds</option>
                    <option value={60}>Every 60 seconds</option>
                  </select>
                </div>

                <div className="py-4 flex items-center justify-between gap-4">
                  <div>
                    <p className="text-[14px] font-semibold text-[#1B1B1E]">
                      Late Arrival Threshold
                    </p>
                    <p className="text-[12px] text-[#44474E]">
                      Check-ins after this window are marked Late rather than Present.
                    </p>
                  </div>
                  <select
                    value={lateAfterMinutes}
                    onChange={(e) => setLateAfterMinutes(Number(e.target.value))}
                    className="min-h-[40px] px-3 rounded-[8px] border border-[#C4C6CF] font-mono text-[12px]"
                  >
                    <option value={10}>10 minutes</option>
                    <option value={15}>15 minutes</option>
                    <option value={20}>20 minutes</option>
                    <option value={30}>30 minutes</option>
                  </select>
                </div>

                <label className="py-4 flex items-center justify-between gap-4 cursor-pointer">
                  <div>
                    <p className="text-[14px] font-semibold text-[#1B1B1E]">
                      Require Registered Smartphone Passkey
                    </p>
                    <p className="text-[12px] text-[#44474E]">
                      Students must authenticate using their registered WebAuthn credential.
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={requirePasskey}
                    onChange={(e) => setRequirePasskey(e.target.checked)}
                    className="w-5 h-5 rounded text-[#0F274A]"
                  />
                </label>

                <label className="py-4 flex items-center justify-between gap-4 cursor-pointer">
                  <div>
                    <p className="text-[14px] font-semibold text-[#1B1B1E]">
                      Enforce Venue GPS Geofence
                    </p>
                    <p className="text-[12px] text-[#44474E]">
                      Evaluates student coordinates against the selected hall perimeter.
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={requireLocation}
                    onChange={(e) => setRequireLocation(e.target.checked)}
                    className="w-5 h-5 rounded text-[#0F274A]"
                  />
                </label>

                <label className="py-4 flex items-center justify-between gap-4 cursor-pointer">
                  <div>
                    <p className="text-[14px] font-semibold text-[#1B1B1E]">
                      Require Live Selfie Capture
                    </p>
                    <p className="text-[12px] text-[#44474E]">
                      Captures a live front-camera photo stored privately in S3 for audit.
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={requireSelfie}
                    onChange={(e) => setRequireSelfie(e.target.checked)}
                    className="w-5 h-5 rounded text-[#0F274A]"
                  />
                </label>

                <label className="py-4 flex items-center justify-between gap-4 cursor-pointer">
                  <div>
                    <p className="text-[14px] font-semibold text-[#1B1B1E]">
                      Allow Manual Verification Requests
                    </p>
                    <p className="text-[12px] text-[#44474E]">
                      Students with GPS drift can submit a flagged case for your review.
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={allowManualVerification}
                    onChange={(e) => setAllowManualVerification(e.target.checked)}
                    className="w-5 h-5 rounded text-[#0F274A]"
                  />
                </label>
              </div>

              <footer className="flex items-center justify-end gap-3 pt-4 border-t border-[#C4C6CF]">
                <Button variant="secondary" onClick={() => setStep(2)}>
                  Back
                </Button>
                <Button
                  loading={launchMutation.isPending}
                  onClick={() => launchMutation.mutate()}
                >
                  <QrCode className="h-4 w-4" />
                  Launch Live Session
                </Button>
              </footer>
            </Card>
          )}
        </div>
      </main>
    </div>
  );
}

export default function NewSessionPage() {
  return (
    <Suspense fallback={<LoadingState label="Loading session builder..." />}>
      <CreateSessionWizard />
    </Suspense>
  );
}
