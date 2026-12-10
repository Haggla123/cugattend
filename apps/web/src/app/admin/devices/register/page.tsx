'use client';

import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { QRCodeSVG } from 'qrcode.react';
import { ArrowLeft, KeyRound, Search } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { useIctOverview } from '@/lib/admin-hooks';
import { useBrowserOrigin } from '@/lib/use-origin';
import { DashboardShell, getAdminNav } from '@/components/layout/dashboard-shell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ErrorBanner, LoadingState, SuccessBanner } from '@/components/ui/states';

interface StudentLookup {
  id: string;
  studentNumber: string;
  firstName: string;
  lastName: string;
  program?: string | null;
  yearLevel?: number | null;
  devices: Array<{ id: string; status: string }>;
}

interface AuthzIssued {
  authorizationId: string;
  code: string;
  expiresAt: string;
  studentNumber: string;
  registrationPath: string;
}

function InitialRegistrationInner() {
  const params = useSearchParams();
  const overview = useIctOverview();
  const [studentNumber, setStudentNumber] = useState(params.get('student') ?? 'CUG/26/0041');
  const [student, setStudent] = useState<StudentLookup | null>(null);
  const [idVerified, setIdVerified] = useState(true);
  const [issued, setIssued] = useState<AuthzIssued | null>(null);
  const [busyLookup, setBusyLookup] = useState(false);
  const [busyIssue, setBusyIssue] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const origin = useBrowserOrigin();

  async function lookupStudent(num?: string) {
    const q = (num ?? studentNumber).trim();
    if (!q) return;
    setError(null);
    setIssued(null);
    setBusyLookup(true);
    try {
      const res = await apiFetch<StudentLookup>(
        `/students/lookup?studentNumber=${encodeURIComponent(q)}`,
      );
      setStudent(res);
    } catch (err) {
      setStudent(null);
      setError((err as Error).message);
    } finally {
      setBusyLookup(false);
    }
  }

  useEffect(() => {
    const initial = studentNumber.trim();
    if (!initial) return;
    let active = true;
    apiFetch<StudentLookup>(`/students/lookup?studentNumber=${encodeURIComponent(initial)}`)
      .then((res) => {
        if (!active) return;
        setStudent(res);
      })
      .catch((err) => {
        if (!active) return;
        setStudent(null);
        setError((err as Error).message);
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function issueCode() {
    if (!student || !idVerified) return;
    setError(null);
    setBusyIssue(true);
    try {
      const res = await apiFetch<AuthzIssued>('/devices/authorizations', {
        method: 'POST',
        body: JSON.stringify({ studentId: student.id }),
      });
      setIssued(res);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusyIssue(false);
    }
  }

  const activeDeviceCount = (student?.devices ?? []).filter((d) => d.status === 'ACTIVE').length;

  return (
    <DashboardShell
      portalLabel="ICT Directorate"
      allowedRoles={['ICT_ADMIN', 'ADMIN']}
      navItems={getAdminNav(overview.data?.kpis.pendingReplacementsCount ?? 0)}
      pageTitle="Initial Device Registration"
      pageSubtitle="Authorise a student's smartphone passkey registration after physical ID verification"
      headerActions={
        <Link href="/admin/devices">
          <Button variant="secondary">
            <ArrowLeft className="h-4 w-4" />
            Back to Device Registry
          </Button>
        </Link>
      }
    >
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 max-w-5xl">
        <Card className="lg:col-span-7 p-6 rounded-[16px] flex flex-col gap-5">
          {error && <ErrorBanner message={error} />}
          {issued && (
            <SuccessBanner
              title="Single-Use Registration Code Issued"
              message={`Code ${issued.code} is active until ${new Date(issued.expiresAt).toLocaleTimeString('en-GH')}.`}
            />
          )}

          <div className="flex gap-2">
            <label className="flex-1 flex flex-col gap-1.5">
              <span className="text-[12px] font-semibold">Student Index Number</span>
              <input
                type="text"
                value={studentNumber}
                onChange={(e) => setStudentNumber(e.target.value)}
                placeholder="CUG/26/0041"
                className="w-full min-h-[44px] px-3.5 rounded-[8px] border border-[#C4C6CF] font-mono text-[14px]"
              />
            </label>
            <div className="flex items-end">
              <Button
                variant="secondary"
                loading={busyLookup}
                onClick={() => void lookupStudent()}
              >
                <Search className="h-4 w-4" />
                Lookup
              </Button>
            </div>
          </div>

          {student && (
            <div className="p-4 rounded-[12px] bg-[#F5F3F6] border border-[#C4C6CF] flex items-center justify-between gap-3">
              <div>
                <p className="text-[16px] font-semibold text-[#1B1B1E]">
                  {student.firstName} {student.lastName}
                </p>
                <p className="text-[12px] text-[#44474E]">
                  {student.program ?? 'Undergraduate'} · Level {(student.yearLevel ?? 1) * 100} ·{' '}
                  {activeDeviceCount > 0 ? 'Has Active Device' : 'No Credential Registered'}
                </p>
              </div>
              <Badge variant="info">ID Found</Badge>
            </div>
          )}

          <label className="flex items-center gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={idVerified}
              onChange={(e) => setIdVerified(e.target.checked)}
              className="w-5 h-5 rounded text-[#0F274A]"
            />
            <span className="text-[14px] text-[#1B1B1E]">
              Student physical ID card verified at ICT Helpdesk
            </span>
          </label>

          <Button
            size="lg"
            disabled={!student || !idVerified}
            loading={busyIssue}
            onClick={() => void issueCode()}
          >
            <KeyRound className="h-4 w-4" />
            Issue Single-Use Registration Authorisation
          </Button>
        </Card>

        <Card className="lg:col-span-5 p-6 rounded-[16px] flex flex-col items-center justify-center gap-4 text-center">
          {issued ? (
            <>
              <div className="p-4 border-2 border-[#0F274A] rounded-[12px] bg-white">
                <QRCodeSVG
                  value={`${origin}${issued.registrationPath}`}
                  size={180}
                  level="M"
                  fgColor="#0F274A"
                />
              </div>
              <div className="space-y-1">
                <p className="font-mono text-[20px] font-bold text-[#0F274A] tracking-wider">
                  {issued.code}
                </p>
                <p className="text-[13px] font-semibold text-[#1B1B1E]">
                  Student creates passkey on their smartphone
                </p>
                <p className="font-mono text-[12px] text-[#44474E]">
                  Expires at {new Date(issued.expiresAt).toLocaleTimeString('en-GH')}
                </p>
                <Link
                  href={issued.registrationPath}
                  className="inline-block mt-2 text-[12px] font-semibold text-[#0F274A] hover:underline"
                >
                  Open Student Registration Page →
                </Link>
              </div>
            </>
          ) : (
            <div className="space-y-2 py-8">
              <KeyRound className="h-10 w-10 text-[#0F274A] mx-auto opacity-70" />
              <p className="text-[14px] font-semibold text-[#1B1B1E]">
                Authorisation QR &amp; Code
              </p>
              <p className="text-[12px] text-[#44474E] max-w-xs">
                Verify the student&apos;s index number and physical ID, then issue a single-use
                passkey registration authorisation.
              </p>
            </div>
          )}
        </Card>
      </div>
    </DashboardShell>
  );
}

export default function InitialDeviceRegistrationPage() {
  return (
    <Suspense fallback={<LoadingState label="Loading device registration..." />}>
      <InitialRegistrationInner />
    </Suspense>
  );
}
