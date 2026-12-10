'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  BadgeCheck,
  Camera,
  CheckCircle2,
  Clock,
  Fingerprint,
  HelpCircle,
  Loader2,
  MapPin,
  Navigation,
  QrCode,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  User,
  XCircle,
} from 'lucide-react';
import { evaluateGeofence, type GeofenceEvaluation } from '@cugattend/shared';
import type {
  AuthenticationResponseJSON,
  PublicKeyCredentialCreationOptionsJSON,
  PublicKeyCredentialRequestOptionsJSON,
} from '@simplewebauthn/browser';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import {
  detectSmartphonePlatform,
  performPasskeyAuthentication,
  performPasskeyRegistration,
} from '@/lib/webauthn';
import { Badge } from '@/components/ui/badge';
import { CugLogo } from '@/components/brand/cug-logo';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ErrorBanner, InfoBanner, SuccessBanner } from '@/components/ui/states';

interface ValidateQrResponse {
  valid: boolean;
  reason?: string;
  tokenState:
    | 'ACTIVE'
    | 'EXPIRED_TOKEN'
    | 'TOKEN_REVOKED'
    | 'SESSION_CLOSED'
    | 'INVALID_QR_TOKEN';
  session?: {
    id: string;
    title?: string | null;
    status: string;
    scheduledStart: string;
    scheduledEnd: string;
    qrRefreshSeconds: number;
    lateAfterMinutes: number;
    requirePasskey: boolean;
    requireLocation: boolean;
    requireSelfie: boolean;
    allowManualVerification: boolean;
    lecturerName: string;
    expiresAt: string;
    course: { id: string; code: string; title: string; section?: string | null };
    venue?: {
      id: string;
      name: string;
      roomNumber?: string | null;
      latitude?: number | null;
      longitude?: number | null;
      geoRadiusMeters?: number | null;
      maxAccuracyMeters?: number | null;
      calibrationStatus?: string;
      campus?: { name: string; code: string } | null;
    } | null;
  };
}

interface EligibilityResponse {
  eligible: boolean;
  reasonCode?: string;
  deviceStatus?: 'ACTIVE' | 'UNBOUND' | 'REVOKED' | 'PENDING_REPLACEMENT' | 'UNAVAILABLE';
  requiresBinding?: boolean;
  existingStatus?: string;
  message: string;
  student?: {
    id?: string;
    studentNumber: string;
    fullName: string;
    program?: string | null;
    yearLevel?: number | null;
    department?: string | null;
  };
  device?: {
    id: string;
    deviceLabel: string;
    platform: string;
    status: string;
    backupState: string;
  } | null;
}

interface BindingVerifyResponse {
  credentialId: string;
  deviceId: string;
  deviceLabel: string;
  platform: string;
  backupState: string;
  status: string;
  bindingProofToken: string;
}

interface SubmitResponse {
  result: 'PRESENT' | 'LATE' | 'PENDING_REVIEW' | 'FAILED';
  failureReason?: string;
  message: string;
  sessionId?: string;
  recordId?: string;
  attemptId?: string;
  confirmationReference?: string;
  checkedInAt?: string;
  distanceMeters?: number | null;
  requiredRadiusMeters?: number;
  locationDetails?: {
    status: 'VERIFIED' | 'REJECTED';
    reason?: string;
    message: string;
    distanceMeters: number | null;
    accuracyMeters: number | null;
    radiusMeters: number;
    simulated: boolean;
  };
  studentAccessToken?: string;
  checks?: {
    passkeyVerified: boolean;
    locationVerified: boolean;
    selfieCaptured: boolean;
    locationSimulated?: boolean;
  };
}

type CheckInScreen =
  | 'LANDING'
  | 'ID_ENTRY'
  | 'ELIGIBILITY_CHECKING'
  | 'DEVICE_BINDING'
  | 'DEVICE_BOUND_CONFIRMED'
  | 'DEVICE_RECOVERY'
  | 'PASSKEY'
  | 'LOCATION_PERMISSION'
  | 'LOCATION_VERIFICATION'
  | 'VERIFICATION_FAILURE'
  | 'SELFIE_CAPTURE'
  | 'SELFIE_PREVIEW'
  | 'SUBMITTING'
  | 'CONFIRMATION'
  | 'EXPIRED';

function formatCountdown(isoTarget?: string): string {
  if (!isoTarget) return '--:--';
  const diff = Math.max(0, Math.floor((new Date(isoTarget).getTime() - Date.now()) / 1000));
  const mins = Math.floor(diff / 60);
  const secs = diff % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function formatClock(iso?: string): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleTimeString('en-GH', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatFullTime(iso?: string): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('en-GH', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function CheckInFlow({ sessionToken }: { sessionToken: string }) {
  const router = useRouter();
  const { setSessionToken } = useAuth();

  const [screen, setScreen] = useState<CheckInScreen>('LANDING');
  const [loadingSession, setLoadingSession] = useState(true);
  const [sessionData, setSessionData] = useState<ValidateQrResponse | null>(null);
  const [countdown, setCountdown] = useState('--:--');

  const [studentNumber, setStudentNumber] = useState('');
  const [eligibility, setEligibility] = useState<EligibilityResponse | null>(null);
  const [stepError, setStepError] = useState<string | null>(null);

  const [bindingProofToken, setBindingProofToken] = useState<string | null>(null);
  const [boundDevice, setBoundDevice] = useState<BindingVerifyResponse | null>(null);
  const [webAuthnAssertion, setWebAuthnAssertion] =
    useState<AuthenticationResponseJSON | null>(null);
  const [passkeyBusy, setPasskeyBusy] = useState(false);

  const [whyLocationOpen, setWhyLocationOpen] = useState(false);
  const [gpsBusy, setGpsBusy] = useState(false);
  const [coords, setCoords] = useState<{
    latitude: number;
    longitude: number;
    accuracyMeters: number;
  } | null>(null);
  const [geoEval, setGeoEval] = useState<GeofenceEvaluation | null>(null);
  const [useTestLocation, setUseTestLocation] = useState(false);
  const [manualReviewRequested, setManualReviewRequested] = useState(false);
  const [manualNote, setManualNote] = useState('');
  const [failureContext, setFailureContext] = useState<{
    title: string;
    subtitle: string;
    resolution: string;
    allowManual: boolean;
  } | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraAttemptKey, setCameraAttemptKey] = useState(0);
  const [selfieDataUrl, setSelfieDataUrl] = useState<string | null>(null);
  const [selfieCapturedAt, setSelfieCapturedAt] = useState<string | null>(null);

  const [submitOutcome, setSubmitOutcome] = useState<SubmitResponse | null>(null);
  const [manualTokenInput, setManualTokenInput] = useState('');
  const [stageTimings, setStageTimings] = useState<Record<string, number>>({});
  const selfieStageStarted = useRef<number | null>(null);

  function recordStageTiming(label: string, startedAt: number) {
    setStageTimings((current) => ({ ...current, [label]: Math.round((performance.now() - startedAt) * 10) / 10 }));
  }

  // Step 1: Validate scanned QR token on load (no student personal data returned)
  useEffect(() => {
    let active = true;
    const startedAt = performance.now();
    try {
      const saved = sessionStorage.getItem('cug-attend-check-in-receipt');
      if (saved) {
        const receipt = JSON.parse(saved) as {
          sessionToken: string;
          expiresAt: number;
          sessionData: ValidateQrResponse;
          eligibility: EligibilityResponse;
          outcome: SubmitResponse;
        };
        const receiptSession = receipt.sessionData.session;
        if (
          receipt.sessionToken === sessionToken &&
          receipt.expiresAt > Date.now() &&
          receiptSession &&
          receipt.eligibility.student
        ) {
          const restoreTimer = window.setTimeout(() => {
            if (!active) return;
            setSessionData(receipt.sessionData);
            setEligibility(receipt.eligibility);
            setSubmitOutcome(receipt.outcome);
            setScreen('CONFIRMATION');
            setCountdown(formatCountdown(receiptSession.scheduledEnd));
            setLoadingSession(false);
          }, 0);
          return () => {
            active = false;
            window.clearTimeout(restoreTimer);
          };
        }
        sessionStorage.removeItem('cug-attend-check-in-receipt');
      }
    } catch {
      sessionStorage.removeItem('cug-attend-check-in-receipt');
    }
    apiFetch<ValidateQrResponse>(`/qr/${encodeURIComponent(sessionToken)}/validate`, {
      tokenOverride: null,
    })
      .then((res) => {
        if (!active) return;
        setSessionData(res);
        if (!res.valid || !res.session) {
          setScreen('EXPIRED');
        } else {
          setScreen('LANDING');
          setCountdown(formatCountdown(res.session.scheduledEnd));
        }
      })
      .catch(() => {
        if (!active) return;
        setSessionData({
          valid: false,
          reason: 'INVALID_QR_TOKEN',
          tokenState: 'INVALID_QR_TOKEN',
        });
        setScreen('EXPIRED');
      })
      .finally(() => {
        recordStageTiming('QR page validation', startedAt);
        if (active) setLoadingSession(false);
      });
    return () => {
      active = false;
    };
  }, [sessionToken]);

  useEffect(() => {
    if (screen === 'SELFIE_CAPTURE') selfieStageStarted.current = performance.now();
    else selfieStageStarted.current = null;
  }, [screen]);

  useEffect(() => {
    const endIso = sessionData?.session?.scheduledEnd;
    if (!endIso) return;
    const timer = setInterval(() => {
      setCountdown(formatCountdown(endIso));
    }, 1000);
    return () => clearInterval(timer);
  }, [sessionData?.session?.scheduledEnd]);

  // Camera lifecycle for Selfie Capture
  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) track.stop();
      streamRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (screen !== 'SELFIE_CAPTURE') {
      stopCamera();
      return;
    }
    let active = true;
    if (!navigator.mediaDevices?.getUserMedia) {
      void Promise.resolve().then(() => {
        if (active) {
          setCameraError(
            'Live camera stream is unavailable in this browser context. Use the photo capture option below to attach selfie evidence.',
          );
        }
      });
      return () => {
        active = false;
      };
    }
    navigator.mediaDevices
      .getUserMedia({
        video: { facingMode: 'user', width: { ideal: 720 }, height: { ideal: 960 } },
        audio: false,
      })
      .then((stream) => {
        if (!active) {
          for (const t of stream.getTracks()) t.stop();
          return;
        }
        setCameraError(null);
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }
      })
      .catch(() => {
        if (!active) return;
        setCameraError(
          'Camera permission was denied or no front-facing camera was detected. Allow camera access and retry, or capture a photo using the button below.',
        );
      });

    return () => {
      active = false;
      stopCamera();
    };
  }, [screen, cameraAttemptKey, stopCamera]);

  const session = sessionData?.session;

  const advanceAfterDeviceVerified = useCallback(
    (overrides?: { assertion?: AuthenticationResponseJSON | null; proofToken?: string | null }) => {
      if (session?.requireLocation) {
        setScreen('LOCATION_PERMISSION');
      } else if (session?.requireSelfie) {
        setScreen('SELFIE_CAPTURE');
      } else {
        void submitFinalCheckIn(overrides);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [session],
  );

  // Step 2: Enter Student ID & Verify Eligibility + Device Status
  async function handleVerifyEligibility(e: React.FormEvent) {
    e.preventDefault();
    const cleaned = studentNumber.trim().toUpperCase();
    if (cleaned.length < 4) {
      setStepError('Enter your official university Student ID (e.g. CUG/23/0418).');
      return;
    }
    setStepError(null);
    setBindingProofToken(null);
    setBoundDevice(null);
    setWebAuthnAssertion(null);
    setScreen('ELIGIBILITY_CHECKING');
    const startedAt = performance.now();
    try {
      const res = await apiFetch<EligibilityResponse>(
        `/check-in/${encodeURIComponent(sessionToken)}/eligibility`,
        {
          method: 'POST',
          tokenOverride: null,
          body: JSON.stringify({ studentNumber: cleaned }),
        },
      );
      recordStageTiming('Student lookup & eligibility API', startedAt);
      setEligibility(res);
      if (!res.eligible) {
        if (
          res.reasonCode === 'DEVICE_REVOKED' ||
          res.reasonCode === 'DEVICE_UNAVAILABLE' ||
          res.reasonCode === 'DEVICE_PENDING_REPLACEMENT'
        ) {
          setScreen('DEVICE_RECOVERY');
          return;
        }
        setStepError(res.message);
        setScreen('ID_ENTRY');
        return;
      }

      if (session?.requirePasskey === false) {
        advanceAfterDeviceVerified();
      } else if (res.requiresBinding) {
        // First-time student: no device registered yet
        setScreen('DEVICE_BINDING');
      } else {
        // Returning student: active device found -> skip binding, authenticate directly
        setScreen('PASSKEY');
      }
    } catch (err) {
      recordStageTiming('Student lookup & eligibility API', startedAt);
      setStepError((err as Error).message);
      setScreen('ID_ENTRY');
    }
  }

  // Step 3A: First-time student smartphone binding (WebAuthn registration)
  async function handleFirstTimeBind() {
    setStepError(null);
    setPasskeyBusy(true);
    const startedAt = performance.now();
    try {
      const cleaned = studentNumber.trim().toUpperCase();
      const platform = detectSmartphonePlatform();
      const options = await apiFetch<PublicKeyCredentialCreationOptionsJSON>(
        `/check-in/${encodeURIComponent(sessionToken)}/webauthn/register/options`,
        {
          method: 'POST',
          tokenOverride: null,
          body: JSON.stringify({ studentNumber: cleaned }),
        },
      );
      const regResponse = await performPasskeyRegistration(options);
      const verified = await apiFetch<BindingVerifyResponse>(
        `/check-in/${encodeURIComponent(sessionToken)}/webauthn/register/verify`,
        {
          method: 'POST',
          tokenOverride: null,
          body: JSON.stringify({
            studentNumber: cleaned,
            response: regResponse,
            platform,
            userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : undefined,
          }),
        },
      );
      setBoundDevice(verified);
      setBindingProofToken(verified.bindingProofToken);
      setScreen('DEVICE_BOUND_CONFIRMED');
    } catch (err) {
      setStepError((err as Error).message);
    } finally {
      recordStageTiming('First-time passkey binding', startedAt);
      setPasskeyBusy(false);
    }
  }

  // Step 3B: Returning student passkey authentication (WebAuthn assertion)
  async function handlePasskeyAuth() {
    setStepError(null);
    setPasskeyBusy(true);
    const startedAt = performance.now();
    try {
      const options = await apiFetch<PublicKeyCredentialRequestOptionsJSON>(
        `/check-in/${encodeURIComponent(sessionToken)}/webauthn/options`,
        {
          method: 'POST',
          tokenOverride: null,
          body: JSON.stringify({ studentNumber: studentNumber.trim().toUpperCase() }),
        },
      );
      const assertion = await performPasskeyAuthentication(options);
      setWebAuthnAssertion(assertion);
      advanceAfterDeviceVerified({ assertion });
    } catch (err) {
      setStepError((err as Error).message);
    } finally {
      recordStageTiming('Returning passkey authentication', startedAt);
      setPasskeyBusy(false);
    }
  }

  // Location Verification (when enabled by session)
  function evaluateAndTransitionLocation(
    lat: number,
    lon: number,
    accuracy: number,
    simulated = false,
  ) {
    const venue = session?.venue;
    const evaluation = evaluateGeofence({
      studentLat: lat,
      studentLon: lon,
      accuracyMeters: accuracy,
      venueLat: venue?.latitude,
      venueLon: venue?.longitude,
      geoRadiusMeters: venue?.geoRadiusMeters ?? 45,
      maxAccuracyMeters: venue?.maxAccuracyMeters ?? 80,
      venueCalibrated:
        simulated ||
        (venue?.calibrationStatus === 'CALIBRATED' &&
          venue.latitude != null &&
          venue.longitude != null &&
          venue.geoRadiusMeters != null),
    });
    setCoords({ latitude: lat, longitude: lon, accuracyMeters: Math.round(accuracy) });
    setGeoEval(evaluation);
    setUseTestLocation(simulated);

    if (evaluation.verified) {
      setManualReviewRequested(false);
      setScreen('LOCATION_VERIFICATION');
    } else {
      const venueName = venue?.name ?? 'the lecture hall';
      const reason = evaluation.reason;
      const title =
        reason === 'VENUE_NOT_CALIBRATED'
          ? 'Venue location needs calibration'
          : reason === 'POOR_GPS_ACCURACY'
            ? 'GPS accuracy too low'
            : reason === 'MISSING_GPS_ACCURACY' || reason === 'MISSING_COORDINATES'
              ? 'Location reading unavailable'
              : 'Outside approved attendance area';
      const subtitle =
        reason === 'VENUE_NOT_CALIBRATED'
          ? evaluation.summary
          : evaluation.distanceMeters != null
            ? `Estimated distance: ${evaluation.distanceMeters}m from ${venueName}.`
            : evaluation.summary;
      const resolution =
        reason === 'VENUE_NOT_CALIBRATED'
          ? 'The ICT Directorate must enter and verify this room’s real GPS coordinates before geofence check-in can continue.'
          : reason === 'POOR_GPS_ACCURACY' || reason === 'MISSING_GPS_ACCURACY'
            ? 'Move near an open area, enable Precise Location, and try again.'
            : reason === 'MISSING_COORDINATES'
              ? 'Check that location permission is enabled, then request a fresh GPS reading.'
              : `Move inside the approved ${venueName} attendance area and retry. If you are already in class, ask your lecturer whether manual review is enabled.`;
      setFailureContext({
        title,
        subtitle,
        resolution,
        allowManual: Boolean(session?.allowManualVerification),
      });
      setScreen('VERIFICATION_FAILURE');
    }
  }

  function handleRequestGps() {
    setStepError(null);
    setGpsBusy(true);
    setUseTestLocation(false);
    setGeoEval(null);
    const startedAt = performance.now();
    if (!window.isSecureContext) {
      setGpsBusy(false);
      setFailureContext({
        title: 'Secure connection required',
        subtitle: 'Your browser only shares location with this page over HTTPS or localhost.',
        resolution: 'Open the check-in link again using the secure HTTPS address from your lecturer.',
        allowManual: Boolean(session?.allowManualVerification),
      });
      setScreen('VERIFICATION_FAILURE');
      return;
    }
    if (!navigator.geolocation) {
      setGpsBusy(false);
      setFailureContext({
        title: 'Location unavailable',
        subtitle: 'Your browser does not support GPS geolocation.',
        resolution: 'Use a supported smartphone browser or request manual verification.',
        allowManual: Boolean(session?.allowManualVerification),
      });
      setScreen('VERIFICATION_FAILURE');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        recordStageTiming('Location permission & reading', startedAt);
        setGpsBusy(false);
        evaluateAndTransitionLocation(
          pos.coords.latitude,
          pos.coords.longitude,
          pos.coords.accuracy,
        );
      },
      (err) => {
        recordStageTiming('Location permission & reading', startedAt);
        setGpsBusy(false);
        setFailureContext({
          title:
            err.code === err.PERMISSION_DENIED
              ? 'Location permission denied'
              : err.code === err.TIMEOUT
                ? 'GPS request timed out'
                : 'Location is unavailable',
          subtitle:
            err.code === err.PERMISSION_DENIED
              ? 'The browser did not allow CUG Attend to read your location.'
              : err.message || 'The browser could not obtain a fresh location reading.',
          resolution:
            err.code === err.PERMISSION_DENIED
              ? 'Enable location access and Precise Location for this browser, then retry.'
              : 'Move near an open area, enable Precise Location, and retry.',
          allowManual: Boolean(session?.allowManualVerification),
        });
        setScreen('VERIFICATION_FAILURE');
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 },
    );
  }

  function handleTestVenueLocation() {
    if (
      process.env.NODE_ENV === 'production' ||
      !session?.title?.startsWith('TEST ONLY')
    ) {
      return;
    }
    const venue = session.venue;
    if (venue?.latitude == null || venue.longitude == null) {
      setFailureContext({
        title: 'Test location not configured',
        subtitle: 'The test venue has no location configured.',
        resolution: 'Ask an administrator to refresh the development test data.',
        allowManual: false,
      });
      setScreen('VERIFICATION_FAILURE');
      return;
    }
    evaluateAndTransitionLocation(venue.latitude, venue.longitude, 5, true);
  }

  // Selfie Capture & Preview (evidence only — no facial recognition)
  function captureFromVideo() {
    const video = videoRef.current;
    if (!video) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth || 480;
    canvas.height = video.videoHeight || 640;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
    setSelfieDataUrl(dataUrl);
    setSelfieCapturedAt(new Date().toISOString());
    if (selfieStageStarted.current != null) recordStageTiming('Selfie camera setup & capture', selfieStageStarted.current);
    setScreen('SELFIE_PREVIEW');
  }

  function handleSelfieFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setSelfieDataUrl(reader.result);
        setSelfieCapturedAt(new Date().toISOString());
        if (selfieStageStarted.current != null) recordStageTiming('Selfie camera setup & capture', selfieStageStarted.current);
        setScreen('SELFIE_PREVIEW');
      }
    };
    reader.readAsDataURL(file);
  }

  // Final Submission & Confirmation
  async function submitFinalCheckIn(overrides?: {
    assertion?: AuthenticationResponseJSON | null;
    proofToken?: string | null;
  }) {
    setStepError(null);
    setScreen('SUBMITTING');
    const assertionToSend = overrides?.assertion ?? webAuthnAssertion;
    const proofToSend = overrides?.proofToken ?? bindingProofToken;

    let selfiePayload: { dataBase64: string; mimeType: string; capturedAt?: string } | undefined;
    if (selfieDataUrl && selfieDataUrl.includes(',')) {
      const [prefix, base64] = selfieDataUrl.split(',');
      const mimeMatch = prefix.match(/data:(.*?);base64/);
      selfiePayload = {
        dataBase64: base64,
        mimeType: mimeMatch?.[1] ?? 'image/jpeg',
        capturedAt: selfieCapturedAt ?? new Date().toISOString(),
      };
    }

    try {
      const startedAt = performance.now();
      const outcome = await apiFetch<SubmitResponse>(
        `/check-in/${encodeURIComponent(sessionToken)}/submit`,
        {
          method: 'POST',
          tokenOverride: null,
          body: JSON.stringify({
            studentNumber: studentNumber.trim().toUpperCase(),
            response: assertionToSend ?? undefined,
            bindingProofToken: proofToSend ?? undefined,
            location: coords ?? undefined,
            useTestLocation: useTestLocation || undefined,
            selfie: selfiePayload,
            requestManualVerification: manualReviewRequested,
            manualVerificationNote: manualNote.trim() || undefined,
          }),
        },
      );
      recordStageTiming('Attendance submission & evidence upload', startedAt);

      setSubmitOutcome(outcome);
      if (outcome.studentAccessToken && outcome.checks?.passkeyVerified) {
        await setSessionToken(outcome.studentAccessToken);
        if (sessionData?.session && eligibility?.student) {
          const receiptOutcome: SubmitResponse = { ...outcome };
          delete receiptOutcome.studentAccessToken;
          sessionStorage.setItem(
            'cug-attend-check-in-receipt',
            JSON.stringify({
              sessionToken,
              expiresAt: Date.now() + 30 * 60_000,
              sessionData,
              eligibility,
              outcome: receiptOutcome,
            }),
          );
        }
      }
      if (outcome.result === 'FAILED') {
        setFailureContext({
          title: 'Attendance could not be recorded',
          subtitle: outcome.message,
          resolution:
            outcome.failureReason === 'LOCATION_FAILED'
              ? `Move closer to ${session?.venue?.name ?? 'the lecture hall'} and retry.`
              : 'Review your check-in details or contact your lecturer.',
          allowManual:
            outcome.failureReason === 'LOCATION_FAILED' &&
            Boolean(session?.allowManualVerification),
        });
        setScreen('VERIFICATION_FAILURE');
      } else {
        setScreen('CONFIRMATION');
      }
    } catch (err) {
      // The request duration is surfaced on success; failed submissions remain available for retry.
      setStepError((err as Error).message);
      setScreen(
        selfieDataUrl
          ? 'SELFIE_PREVIEW'
          : session?.requireSelfie
            ? 'SELFIE_CAPTURE'
            : session?.requireLocation
              ? 'LOCATION_VERIFICATION'
              : eligibility?.requiresBinding
                ? 'DEVICE_BOUND_CONFIRMED'
                : 'PASSKEY',
      );
    }
  }

  const totalSteps =
    1 +
    (session?.requirePasskey !== false ? 1 : 0) +
    (session?.requireLocation ? 1 : 0) +
    (session?.requireSelfie ? 1 : 0);

  const getStepNumber = (target: 'ID' | 'DEVICE' | 'LOCATION' | 'SELFIE') => {
    if (target === 'ID') return 1;
    let step = 1;
    if (session?.requirePasskey !== false) step += 1;
    if (target === 'DEVICE') return step;
    if (session?.requireLocation) step += 1;
    if (target === 'LOCATION') return step;
    if (session?.requireSelfie) step += 1;
    return step;
  };

  const renderBrandHeader = (badge?: React.ReactNode) => (
    <header className="flex items-center justify-between gap-3">
      <CugLogo subtitle="Catholic University of Ghana" />
      {badge}
    </header>
  );

  const renderProgressHeader = (step: number, backTo: CheckInScreen, backLabel: string) => (
    <header className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <button
          type="button"
          onClick={() => {
            setStepError(null);
            setScreen(backTo);
          }}
          aria-label={backLabel}
          className="inline-flex items-center justify-center w-10 h-10 -ml-2 rounded-full text-[#176B3A] hover:bg-[#E2E8F0] cursor-pointer transition-colors"
        >
          <ArrowLeft className="h-5 w-5" aria-hidden="true" />
        </button>
        <Badge variant="navy" className="tabular-nums">
          Step {step} of {totalSteps}
        </Badge>
      </div>
      <div className="w-full h-2 rounded-full bg-[#E2E8F0] overflow-hidden">
        <div
          className="h-full rounded-full bg-gradient-to-r from-[#176B3A] to-[#A87500] transition-all duration-200"
          style={{ width: `${Math.round((step / totalSteps) * 100)}%` }}
        />
      </div>
    </header>
  );

  const renderStudentConfirmationBanner = () =>
    eligibility?.student ? (
      <Card className="p-4 bg-[#FFF8E1] border-[#D8C68E] flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Badge variant="info">Record Found</Badge>
            <span className="font-mono text-[12px] font-semibold text-[#176B3A] tabular-nums">
              {eligibility.student.studentNumber}
            </span>
          </div>
          <p className="text-[16px] font-bold text-[#0F172A] mt-1 truncate">
            {eligibility.student.fullName}
          </p>
          {(eligibility.student.program || eligibility.student.department) && (
            <p className="text-[12px] text-[#475569] truncate">
              {eligibility.student.program ?? eligibility.student.department}
            </p>
          )}
        </div>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => {
            setStepError(null);
            setScreen('ID_ENTRY');
          }}
        >
          Change ID
        </Button>
      </Card>
    ) : null;

  if (loadingSession) {
    return (
      <div className="min-h-screen bg-[#F3F5F9] flex justify-center">
        <div className="w-full max-w-[420px] min-h-screen flex flex-col justify-center items-center px-5 gap-4 text-center">
          <div className="w-14 h-14 rounded-full bg-[#FFF2C6] text-[#176B3A] flex items-center justify-center">
            <Loader2 className="h-7 w-7 animate-spin" aria-hidden="true" />
          </div>
          <p className="font-headline text-[18px] font-bold text-[#176B3A]">
            Opening CUG Attend session...
          </p>
          <p className="text-[13px] text-[#475569]">Validating classroom QR token</p>
        </div>
      </div>
    );
  }

  // Expired / Invalid / Closed QR Session
  if (screen === 'EXPIRED') {
    return (
      <div className="min-h-screen bg-[#F3F5F9] flex justify-center">
        <div className="w-full max-w-[420px] min-h-screen flex flex-col justify-between px-5 py-6 gap-6">
          {renderBrandHeader(
            <Badge variant="danger">
              <XCircle className="h-3.5 w-3.5" />
              {sessionData?.tokenState === 'SESSION_CLOSED' ? 'Session Closed' : 'QR Expired'}
            </Badge>,
          )}

          <main className="flex flex-col gap-5 flex-1 justify-center">
            <div className="flex flex-col items-center text-center gap-3">
              <div className="w-16 h-16 rounded-full bg-[#FEE2E2] text-[#B6191A] flex items-center justify-center border border-[#FCA5A5]">
                <QrCode className="h-8 w-8" aria-hidden="true" />
              </div>
              <h1 className="font-headline text-[26px] font-bold leading-tight text-[#0F172A]">
                {sessionData?.tokenState === 'SESSION_CLOSED'
                  ? 'This lecture session has ended'
                  : 'This QR code has expired'}
              </h1>
              <p className="text-[14px] text-[#475569] leading-relaxed">
                Lecture QR codes rotate frequently and expire when a session closes. Point your
                smartphone camera at the active QR code displayed by your lecturer in class.
              </p>
            </div>

            <Card className="p-4 space-y-3 border-[#CBD5E1]">
              <p className="text-[12px] font-semibold text-[#176B3A]">
                Have a refreshed QR token?
              </p>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={manualTokenInput}
                  onChange={(e) => setManualTokenInput(e.target.value)}
                  placeholder="Paste QR token or check-in link..."
                  className="flex-1 h-10 rounded-[8px] border border-[#CBD5E1] px-3 font-mono text-[13px] bg-white"
                />
                <Button
                  size="md"
                  onClick={() => {
                    const cleaned = manualTokenInput.trim().split('/').pop();
                    if (cleaned) router.push(`/check-in/${encodeURIComponent(cleaned)}`);
                  }}
                >
                  Open
                </Button>
              </div>
            </Card>
          </main>

          <footer className="text-center text-[12px] text-[#64748B]">
            Catholic University of Ghana · Verified Attendance System
          </footer>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-transparent flex justify-center">
      <div className="w-full max-w-[460px] min-h-screen bg-white/25 backdrop-blur-xl flex flex-col justify-between px-5 py-5 sm:px-7 sm:py-7 gap-5">
        {/* Step 1: QR Session Landing */}
        {screen === 'LANDING' && session && (
          <>
            {renderBrandHeader(
              <Badge variant="danger">
                <span className="w-2 h-2 rounded-full bg-[#B6191A]" aria-hidden="true" />
                Live Session
              </Badge>,
            )}

            <main className="flex flex-col gap-4 flex-1">
              <section className="flex flex-col gap-1.5 pt-2">
                <span className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#A87500]">
                  QR code verified
                </span>
                <h1 className="font-headline text-[28px] font-bold leading-[1.12] tracking-tight text-[#176B3A]">
                  You’re ready to check in
                </h1>
                <p className="text-[15px] leading-6 text-[#475569]">
                  Check the session details, then continue with your student ID.
                </p>
              </section>

              <Card className="p-5 flex flex-col gap-4 rounded-[22px] border border-white/80 border-t-[3px] border-t-[#176B3A] bg-white/75 shadow-[0_24px_65px_-38px_rgba(12,59,32,0.32)] backdrop-blur-2xl">
                <header className="flex items-start justify-between gap-3 pb-3 border-b border-[#E2E8F0]/80">
                  <div className="flex flex-col gap-1">
                    <span className="font-mono text-[12px] font-semibold text-[#B6191A] tabular-nums">
                      {session.course.code} · {session.course.section ?? 'SECTION A'}
                    </span>
                    <h2 className="text-[18px] font-bold text-[#0F172A]">
                      {session.course.title}
                    </h2>
                  </div>
                  <Badge variant="info" className="font-mono tabular-nums shrink-0">
                    {countdown} left
                  </Badge>
                </header>

                <div className="grid grid-cols-1 gap-3">
                  <div className="flex items-center gap-3">
                    <div className="h-9 w-9 rounded-[8px] bg-[#FFF2C6] text-[#176B3A] flex items-center justify-center shrink-0">
                      <User className="h-4 w-4" aria-hidden="true" />
                    </div>
                    <div>
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-[#64748B]">
                        Lecturer
                      </p>
                      <p className="text-[14px] font-medium text-[#0F172A]">
                        {session.lecturerName}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <div className="h-9 w-9 rounded-[8px] bg-[#FEE2E2] text-[#B6191A] flex items-center justify-center shrink-0">
                      <MapPin className="h-4 w-4" aria-hidden="true" />
                    </div>
                    <div>
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-[#64748B]">
                        Venue &amp; Campus
                      </p>
                      <p className="text-[14px] font-medium text-[#0F172A]">
                        {session.venue?.name ?? 'Main Lecture Hall'}
                        {session.venue?.campus?.name ? ` · ${session.venue.campus.name}` : ''}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <div className="h-9 w-9 rounded-[8px] bg-[#DCFCE7] text-[#15803D] flex items-center justify-center shrink-0">
                      <Clock className="h-4 w-4" aria-hidden="true" />
                    </div>
                    <div>
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-[#64748B]">
                        Session Window
                      </p>
                      <p className="font-mono text-[12px] font-medium text-[#0F172A] tabular-nums">
                        {formatClock(session.scheduledStart)} – {formatClock(session.scheduledEnd)}
                      </p>
                    </div>
                  </div>
                </div>
              </Card>

              <Card className="flex items-center gap-3 rounded-2xl border border-white/80 bg-white/45 px-4 py-3 text-[13px] leading-5 text-[#475569] shadow-sm backdrop-blur-xl">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#DDF1E3]/75 text-[#176B3A]">
                  <BadgeCheck className="h-4 w-4" aria-hidden="true" />
                </span>
                <p>
                  <span className="font-semibold text-[#176B3A]">Next:</span> student ID
                  {session.requirePasskey !== false ? ' and phone verification' : ''}
                  {session.requireLocation ? ', with location check' : ''}
                  {session.requireSelfie ? ' and a quick selfie' : ''}.
                </p>
              </Card>
              {Object.keys(stageTimings).length > 0 && (
                <Card className="p-4">
                  <h2 className="text-xs font-bold uppercase tracking-wide text-[#176B3A]">Measured check-in timings</h2>
                  <p className="mt-1 text-[11px] text-slate-500">Browser wall-clock measurements for this device and network. Passkey and selfie stages include time spent completing each action.</p>
                  <dl className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {Object.entries(stageTimings).map(([label, duration]) => (
                      <div key={label} className="flex items-center justify-between gap-3 rounded-xl bg-white/65 px-3 py-2 text-xs">
                        <dt className="text-slate-600">{label}</dt><dd className="font-mono font-semibold tabular-nums text-[#176B3A]">{duration.toFixed(1)} ms</dd>
                      </div>
                    ))}
                  </dl>
                </Card>
              )}
            </main>

            <footer className="flex flex-col gap-2.5 pt-2">
              <Button size="lg" onClick={() => setScreen('ID_ENTRY')} className="w-full">
                Start Attendance Check-In
                <ArrowRight className="h-5 w-5" aria-hidden="true" />
              </Button>
            </footer>
          </>
        )}

        {/* Step 2: Student ID Entry */}
        {screen === 'ID_ENTRY' && session && (
          <>
            {renderProgressHeader(getStepNumber('ID'), 'LANDING', 'Back to session')}
            <main className="flex flex-col gap-5 flex-1">
              <section className="flex flex-col gap-1.5">
                <h1 className="font-headline text-[26px] font-bold leading-tight text-[#176B3A]">
                  Enter your Student ID
                </h1>
                <p className="text-[14px] text-[#475569]">
                  We will verify your enrollment in{' '}
                  <span className="font-mono font-semibold text-[#0F172A]">
                    {session.course.code}
                  </span>{' '}
                  and check your registered smartphone status.
                </p>
              </section>

              {stepError && <ErrorBanner title="Eligibility Check" message={stepError} />}

              <form id="student-id-form" onSubmit={handleVerifyEligibility} className="space-y-4">
                <Card className="p-5 rounded-[16px] flex flex-col gap-3 border-t-[3px] border-t-[#176B3A]">
                  <label className="flex flex-col gap-1.5">
                    <span className="text-[12px] font-semibold text-[#0F172A]">
                      University Student ID Number
                    </span>
                    <input
                      type="text"
                      required
                      autoFocus
                      value={studentNumber}
                      onChange={(e) => setStudentNumber(e.target.value)}
                      placeholder="e.g. CUG/23/0418"
                      className="w-full h-12 px-3.5 rounded-[8px] border border-[#CBD5E1] bg-white font-mono text-[15px] text-[#0F172A] uppercase focus:border-[#176B3A] focus:outline-none focus:ring-2 focus:ring-[#176B3A]/15"
                    />
                    <span className="text-[12px] text-[#64748B]">
                      Enter only your university index/student ID number.
                    </span>
                  </label>
                </Card>

                <InfoBanner
                  title="Automatic Device Detection"
                  message="Returning students with an active registered phone will skip device setup automatically. First-time students will register this phone once."
                />
              </form>
            </main>

            <footer className="flex flex-col gap-3 pt-2">
              <Button form="student-id-form" type="submit" size="lg" className="w-full">
                Verify Student ID &amp; Continue
                <ArrowRight className="h-5 w-5" />
              </Button>
            </footer>
          </>
        )}

        {/* Eligibility Checking Spinner */}
        {screen === 'ELIGIBILITY_CHECKING' && (
          <>
            {renderProgressHeader(getStepNumber('ID'), 'ID_ENTRY', 'Cancel')}
            <main className="flex-1 flex flex-col items-center justify-center text-center gap-4">
              <div className="w-16 h-16 rounded-full bg-[#FFF2C6] text-[#176B3A] flex items-center justify-center">
                <Loader2 className="h-8 w-8 animate-spin" aria-hidden="true" />
              </div>
              <h1 className="font-headline text-[22px] font-bold text-[#176B3A]">
                Verifying student record
              </h1>
              <p className="text-[14px] text-[#475569] max-w-xs">
                Confirming active status, enrollment in{' '}
                <span className="font-mono font-semibold">{session?.course.code}</span>, and
                registered device status...
              </p>
            </main>
            <div />
          </>
        )}

        {/* Step 3A (First-Time Student): Bind This Smartphone */}
        {screen === 'DEVICE_BINDING' && eligibility?.student && (
          <>
            {renderProgressHeader(getStepNumber('DEVICE'), 'ID_ENTRY', 'Back to Student ID')}
            <main className="flex flex-col gap-4 flex-1">
              <section className="flex flex-col gap-1.5">
                <div className="flex items-center gap-2">
                  <Badge variant="info">First-Time Registration</Badge>
                </div>
                <h1 className="font-headline text-[25px] font-bold leading-tight text-[#176B3A]">
                  Register &amp; bind this smartphone
                </h1>
                <p className="text-[14px] text-[#475569]">
                  Confirm your name below, then bind this phone so future lecture check-ins skip
                  registration.
                </p>
              </section>

              {renderStudentConfirmationBanner()}

              {stepError && <ErrorBanner title="Device Binding Failed" message={stepError} />}

              <Card className="p-5 rounded-[16px] space-y-3.5 border-t-[3px] border-t-[#A87500]">
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 rounded-[10px] bg-[#FFF2C6] text-[#A87500] flex items-center justify-center shrink-0">
                    <Smartphone className="h-6 w-6" aria-hidden="true" />
                  </div>
                  <div>
                    <h2 className="text-[15px] font-bold text-[#0F172A]">
                      What you are approving
                    </h2>
                    <p className="text-[12px] text-[#475569]">
                      One primary smartphone per student account
                    </p>
                  </div>
                </div>

                <ul className="space-y-2 text-[13px] text-[#334155] pt-1">
                  <li className="flex items-start gap-2">
                    <CheckCircle2 className="h-4 w-4 text-[#15803D] shrink-0 mt-0.5" />
                    <span>
                      Your phone creates a secure WebAuthn passkey linked to{' '}
                      <span className="font-mono font-semibold">
                        {eligibility.student.studentNumber}
                      </span>
                      .
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <CheckCircle2 className="h-4 w-4 text-[#15803D] shrink-0 mt-0.5" />
                    <span>
                      Your phone&apos;s own fingerprint, face unlock, or screen lock verifies you
                      locally.
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <ShieldCheck className="h-4 w-4 text-[#A87500] shrink-0 mt-0.5" />
                    <span>
                      CUG Attend never asks for your phone PIN and never stores private keys or
                      biometric data.
                    </span>
                  </li>
                </ul>
              </Card>
            </main>

            <footer className="flex flex-col gap-2.5 pt-2">
              <Button
                size="lg"
                loading={passkeyBusy}
                onClick={handleFirstTimeBind}
                className="w-full"
              >
                <Fingerprint className="h-5 w-5" aria-hidden="true" />
                Register &amp; Bind This Smartphone
              </Button>
            </footer>
          </>
        )}

        {/* Step 3A Confirmed: Device Successfully Registered */}
        {screen === 'DEVICE_BOUND_CONFIRMED' && eligibility?.student && boundDevice && (
          <>
            {renderProgressHeader(getStepNumber('DEVICE'), 'ID_ENTRY', 'Back')}
            <main className="flex flex-col gap-5 flex-1 justify-center">
              <section className="flex flex-col items-center text-center gap-3">
                <div className="w-18 h-18 rounded-full bg-[#DCFCE7] text-[#15803D] border border-[#86EFAC] flex items-center justify-center">
                  <CheckCircle2 className="h-9 w-9" aria-hidden="true" />
                </div>
                <Badge variant="success">Device Bound</Badge>
                <h1 className="font-headline text-[25px] font-bold leading-tight text-[#176B3A]">
                  Smartphone registered!
                </h1>
                <p className="text-[14px] text-[#475569]">
                  This phone is now linked to{' '}
                  <span className="font-semibold text-[#0F172A]">
                    {eligibility.student.fullName}
                  </span>
                  . Next time you scan a lecture QR code, you will skip this setup.
                </p>
              </section>

              <SuccessBanner
                title="First-Time Device Registration Confirmed"
                message="Your WebAuthn credential is active. Continue to complete your lecture check-in."
              />

              <Card className="p-5 rounded-[16px] space-y-2.5 text-[13px]">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-[#475569]">Registered Device</span>
                  <span className="font-semibold text-[#0F172A]">{boundDevice.deviceLabel}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-[#475569]">Platform</span>
                  <span className="text-[#0F172A]">{boundDevice.platform}</span>
                </div>
                <div className="flex items-center justify-between pt-2 border-t border-[#E2E8F0]">
                  <span className="font-semibold text-[#475569]">Credential Status</span>
                  <Badge variant="success">Active</Badge>
                </div>
              </Card>
            </main>

            <footer className="flex flex-col gap-2.5 pt-2">
              <Button
                variant="success"
                size="lg"
                onClick={() => advanceAfterDeviceVerified({ proofToken: boundDevice.bindingProofToken })}
                className="w-full"
              >
                {session?.requireLocation
                  ? 'Continue to Location Verification'
                  : session?.requireSelfie
                    ? 'Continue to Selfie Verification'
                    : 'Record Attendance'}
                <ArrowRight className="h-5 w-5" aria-hidden="true" />
              </Button>
            </footer>
          </>
        )}

        {/* Revoked / Unavailable / Pending Replacement Recovery Screen */}
        {screen === 'DEVICE_RECOVERY' && eligibility && (
          <>
            {renderProgressHeader(getStepNumber('ID'), 'ID_ENTRY', 'Back to Student ID')}
            <main className="flex flex-col gap-5 flex-1 justify-center">
              <section className="flex flex-col items-center text-center gap-3">
                <div className="w-16 h-16 rounded-full bg-[#FEE2E2] text-[#B6191A] border border-[#FCA5A5] flex items-center justify-center">
                  <ShieldAlert className="h-8 w-8" aria-hidden="true" />
                </div>
                <Badge variant="danger">
                  {eligibility.reasonCode === 'DEVICE_PENDING_REPLACEMENT'
                    ? 'Replacement In Progress'
                    : 'Device Recovery Required'}
                </Badge>
                <h1 className="font-headline text-[24px] font-bold leading-tight text-[#0F172A]">
                  {eligibility.reasonCode === 'DEVICE_REVOKED'
                    ? 'Registered device revoked'
                    : eligibility.reasonCode === 'DEVICE_PENDING_REPLACEMENT'
                      ? 'Device replacement pending'
                      : 'Registered device unavailable'}
                </h1>
                <p className="text-[14px] text-[#475569] leading-relaxed">
                  {eligibility.message}
                </p>
              </section>

              {renderStudentConfirmationBanner()}

              <Card className="p-4 bg-[#FFFBEB] border-[#FCD34D] space-y-2 text-[13px] text-[#78350F]">
                <div className="flex items-center gap-2 font-semibold">
                  <HelpCircle className="h-4 w-4 shrink-0" />
                  <span>ICT Directorate Support Process</span>
                </div>
                <p>
                  For account security, CUG Attend prevents automatic re-registration when an
                  existing credential has been revoked or suspended. Visit the ICT Helpdesk with
                  your student ID card to authorize a replacement device.
                </p>
              </Card>
            </main>

            <footer className="flex flex-col gap-2.5 pt-2">
              <Button variant="secondary" size="lg" onClick={() => setScreen('ID_ENTRY')} className="w-full">
                Try Another Student ID
              </Button>
            </footer>
          </>
        )}

        {/* Step 3B (Returning Student): Authenticate Existing Registered Device */}
        {screen === 'PASSKEY' && eligibility?.student && (
          <>
            {renderProgressHeader(getStepNumber('DEVICE'), 'ID_ENTRY', 'Back to Student ID')}
            <main className="flex flex-col gap-4 flex-1 justify-center">
              <section className="flex flex-col items-center text-center gap-3">
                <div className="w-18 h-18 rounded-full bg-[#FFF2C6] text-[#176B3A] border border-[#F3E3AA] flex items-center justify-center">
                  <Fingerprint className="h-9 w-9" aria-hidden="true" />
                </div>
                <Badge variant="success">
                  <BadgeCheck className="h-3.5 w-3.5" />
                  Device Already Registered
                </Badge>
                <h1 className="font-headline text-[25px] font-bold leading-tight text-[#176B3A]">
                  Authenticate your phone
                </h1>
                <p className="text-[14px] text-[#475569]">
                  Use your smartphone&apos;s fingerprint, face unlock, or screen lock to confirm
                  your registered passkey.
                </p>
              </section>

              {renderStudentConfirmationBanner()}

              {stepError && <ErrorBanner title="Passkey Verification" message={stepError} />}

              <Card className="p-5 rounded-[16px] flex flex-col gap-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12px] font-semibold text-[#475569]">Registered Device</span>
                  <span className="text-[14px] font-semibold text-[#0F172A]">
                    {eligibility.device?.deviceLabel ?? 'Registered Smartphone'}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12px] font-semibold text-[#475569]">Platform</span>
                  <span className="text-[13px] text-[#334155]">
                    {eligibility.device?.platform ?? 'Smartphone'}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#E2E8F0]">
                  <span className="text-[12px] font-semibold text-[#475569]">Credential Status</span>
                  <Badge variant="success">
                    <BadgeCheck className="h-3.5 w-3.5" />
                    Active
                  </Badge>
                </div>
              </Card>
            </main>

            <footer className="flex flex-col gap-2.5 pt-2">
              <Button
                size="lg"
                loading={passkeyBusy}
                onClick={handlePasskeyAuth}
                className="w-full"
              >
                <Fingerprint className="h-5 w-5" aria-hidden="true" />
                Authenticate with Registered Device
              </Button>
            </footer>
          </>
        )}

        {/* Location Permission (when required by session) */}
        {screen === 'LOCATION_PERMISSION' && session && (
          <>
            {renderProgressHeader(
              getStepNumber('LOCATION'),
              eligibility?.requiresBinding ? 'DEVICE_BOUND_CONFIRMED' : 'PASSKEY',
              'Back to Device Check',
            )}
            <main className="flex flex-col gap-5 flex-1 justify-center">
              <section className="flex flex-col items-center text-center gap-4">
                <div className="w-20 h-20 rounded-full bg-[#FFF2C6] text-[#A87500] flex items-center justify-center">
                  <Navigation className="h-9 w-9" aria-hidden="true" />
                </div>
                <div className="flex flex-col gap-1.5">
                  <h1 className="font-headline text-[25px] font-bold leading-tight text-[#176B3A]">
                    Confirm lecture hall location
                  </h1>
                  <p className="text-[14px] text-[#475569]">
                    CUG Attend checks one GPS reading to confirm you are near{' '}
                    <span className="font-semibold text-[#0F172A]">
                      {session.venue?.name ?? 'the lecture hall'}
                    </span>
                    . Location is not tracked continuously.
                  </p>
                  <p className="text-[12px] text-[#64748B]">
                    Approved area: {session.venue?.geoRadiusMeters ?? 'Not configured'}m radius
                    {session.venue?.maxAccuracyMeters != null
                      ? ` · GPS error limit ±${session.venue.maxAccuracyMeters}m`
                      : ''}
                  </p>
                </div>
              </section>

              {whyLocationOpen && (
                <InfoBanner
                  title="Privacy & Signal Limitations"
                  message="Only a single GPS reading is checked at check-in alongside your passkey and selfie. If indoor GPS drifts, you can request manual lecturer review."
                />
              )}
            </main>

            <footer className="flex flex-col gap-2.5 pt-2">
              <Button size="lg" loading={gpsBusy} onClick={handleRequestGps} className="w-full">
                <MapPin className="h-5 w-5" aria-hidden="true" />
                Allow Precise Location
              </Button>
              {process.env.NODE_ENV !== 'production' && session.title?.startsWith('TEST ONLY') && (
                <Button
                  variant="secondary"
                  size="md"
                  onClick={handleTestVenueLocation}
                  className="w-full"
                >
                  <MapPin className="h-4 w-4" />
                  Simulate approved test location · development only
                </Button>
              )}
              <Button
                variant="ghost"
                size="md"
                onClick={() => setWhyLocationOpen((v) => !v)}
                className="w-full"
              >
                Why is location required?
              </Button>
            </footer>
          </>
        )}

        {/* Location Verified */}
        {screen === 'LOCATION_VERIFICATION' && geoEval && session && (
          <>
            {renderProgressHeader(
              getStepNumber('LOCATION'),
              'LOCATION_PERMISSION',
              'Back to Location',
            )}
            <main className="flex flex-col gap-5 flex-1">
              <section className="flex flex-col gap-1.5">
                <h1 className="font-headline text-[25px] font-bold leading-tight text-[#176B3A]">
                  Lecture hall location verified
                </h1>
                <p className="text-[14px] text-[#475569]">
                  Confirmed inside the {session.venue?.name ?? 'lecture hall'} geofence.
                </p>
              </section>

              <Card className="p-5 rounded-[20px] flex flex-col items-center gap-4 border-white/90 bg-white/70 shadow-[0_20px_55px_-34px_rgba(12,59,32,0.28)] backdrop-blur-2xl">
                <div className="relative w-28 h-28 rounded-full bg-[#DCFCE7]/50 border-2 border-dashed border-[#15803D] flex items-center justify-center">
                  <div className="w-16 h-16 rounded-full bg-[#DCFCE7] flex items-center justify-center text-[#15803D]">
                    <MapPin className="h-8 w-8" aria-hidden="true" />
                  </div>
                </div>
                <div className="flex flex-col items-center text-center gap-1">
                  <Badge variant="success">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    {useTestLocation
                      ? 'Simulated test location'
                      : `Inside ${session.venue?.name ?? 'Lecture Hall'} zone`}
                  </Badge>
                  {useTestLocation && (
                    <p className="text-[11px] font-semibold text-[#A87500]">
                      Development/test simulation · not a real GPS reading
                    </p>
                  )}
                </div>
                <div className="grid w-full grid-cols-3 gap-2 border-t border-[#E2E8F0] pt-4 text-center">
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-[#64748B]">Distance</p>
                    <p className="mt-1 font-mono text-[13px] font-semibold text-[#176B3A]">{geoEval.distanceMeters ?? '—'}m</p>
                  </div>
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-[#64748B]">GPS accuracy</p>
                    <p className="mt-1 font-mono text-[13px] font-semibold text-[#176B3A]">±{geoEval.accuracyMeters ?? '—'}m</p>
                  </div>
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-[#64748B]">Zone radius</p>
                    <p className="mt-1 font-mono text-[13px] font-semibold text-[#176B3A]">{geoEval.effectiveRadiusMeters}m</p>
                  </div>
                </div>
              </Card>
            </main>

            <footer className="flex flex-col gap-3 pt-2">
              <Button
                size="lg"
                onClick={() => {
                  if (session.requireSelfie) {
                    setScreen('SELFIE_CAPTURE');
                  } else {
                    void submitFinalCheckIn();
                  }
                }}
                className="w-full"
              >
                {session.requireSelfie ? 'Continue to Selfie Evidence' : 'Submit Attendance'}
                <ArrowRight className="h-5 w-5" />
              </Button>
            </footer>
          </>
        )}

        {/* Verification Failure */}
        {screen === 'VERIFICATION_FAILURE' && failureContext && (
          <>
            {renderBrandHeader(
              <Badge variant="danger">
                <AlertCircle className="h-3.5 w-3.5" />
                Check Failed
              </Badge>,
            )}

            <main className="flex flex-col gap-5 flex-1 justify-center">
              <section className="flex flex-col items-center text-center gap-3">
                <div className="w-16 h-16 rounded-full bg-[#FEE2E2] text-[#B6191A] flex items-center justify-center">
                  <ShieldAlert className="h-8 w-8" aria-hidden="true" />
                </div>
                <h1 className="font-headline text-[25px] font-bold leading-tight text-[#0F172A]">
                  {failureContext.title}
                </h1>
                <p className="text-[14px] text-[#475569]">{failureContext.subtitle}</p>
              </section>

              <ErrorBanner title="How to resolve this" message={failureContext.resolution} />

              {session?.requireLocation && (
                <Card className="grid grid-cols-2 gap-3 rounded-2xl border-white/85 bg-white/60 p-4 text-[12px] backdrop-blur-xl">
                  <div>
                    <p className="font-semibold uppercase tracking-wide text-[#64748B]">Location status</p>
                    <p className="mt-1 font-semibold text-[#B6191A]">{failureContext.title}</p>
                  </div>
                  <div>
                    <p className="font-semibold uppercase tracking-wide text-[#64748B]">Distance</p>
                    <p className="mt-1 font-mono font-semibold text-[#0F172A]">
                      {geoEval?.distanceMeters ?? submitOutcome?.locationDetails?.distanceMeters ?? 'Not available'}
                      {geoEval?.distanceMeters != null || submitOutcome?.locationDetails?.distanceMeters != null ? 'm' : ''}
                    </p>
                  </div>
                  <div>
                    <p className="font-semibold uppercase tracking-wide text-[#64748B]">GPS accuracy</p>
                    <p className="mt-1 font-mono font-semibold text-[#0F172A]">
                      {geoEval?.accuracyMeters ?? submitOutcome?.locationDetails?.accuracyMeters ?? 'Not available'}
                      {geoEval?.accuracyMeters != null || submitOutcome?.locationDetails?.accuracyMeters != null ? 'm' : ''}
                    </p>
                  </div>
                  <div>
                    <p className="font-semibold uppercase tracking-wide text-[#64748B]">Approved zone radius</p>
                    <p className="mt-1 font-mono font-semibold text-[#176B3A]">
                      {geoEval?.effectiveRadiusMeters ?? submitOutcome?.locationDetails?.radiusMeters ?? session.venue?.geoRadiusMeters ?? 'Not configured'}m
                    </p>
                  </div>
                </Card>
              )}

              {failureContext.allowManual && (
                <Card className="p-4 space-y-2.5">
                  <label className="flex flex-col gap-1.5">
                    <span className="text-[12px] font-semibold text-[#0F172A]">
                      Note for Lecturer (if requesting manual verification)
                    </span>
                    <textarea
                      rows={2}
                      value={manualNote}
                      onChange={(e) => setManualNote(e.target.value)}
                      placeholder="e.g. Sitting inside Lecture Hall B2, GPS drifting..."
                      className="w-full rounded-[8px] border border-[#CBD5E1] px-3 py-2 text-[13px]"
                    />
                  </label>
                </Card>
              )}
            </main>

            <footer className="flex flex-col gap-2.5 pt-2">
              {session?.requireLocation && (
                <Button
                  size="lg"
                  onClick={() => setScreen('LOCATION_PERMISSION')}
                  className="w-full"
                >
                  <RefreshCw className="h-4 w-4" />
                  Retry Location Check
                </Button>
              )}
              {failureContext.allowManual && (
                <Button
                  variant="secondary"
                  size="lg"
                  onClick={() => {
                    setManualReviewRequested(true);
                    if (session?.requireSelfie && !selfieDataUrl) {
                      setScreen('SELFIE_CAPTURE');
                    } else {
                      void submitFinalCheckIn();
                    }
                  }}
                  className="w-full"
                >
                  Request Manual Verification
                </Button>
              )}
            </footer>
          </>
        )}

        {/* Step 4 / 6: Selfie Evidence Capture (no facial recognition) */}
        {screen === 'SELFIE_CAPTURE' && (
          <>
            {renderProgressHeader(
              getStepNumber('SELFIE'),
              session?.requireLocation
                ? 'LOCATION_VERIFICATION'
                : eligibility?.requiresBinding
                  ? 'DEVICE_BOUND_CONFIRMED'
                  : 'PASSKEY',
              'Back',
            )}
            <main className="flex flex-col gap-4 flex-1">
              <section className="flex flex-col gap-1">
                <h1 className="font-headline text-[25px] font-bold leading-tight text-[#176B3A]">
                  Capture attendance selfie
                </h1>
                <p className="text-[14px] text-[#475569]">
                  Take a clear front-facing photo as attendance evidence. Stored privately for
                  lecturer verification only.
                </p>
              </section>

              {cameraError && <ErrorBanner title="Camera Access" message={cameraError} />}

              <div className="relative w-full aspect-[3/4] rounded-[16px] overflow-hidden bg-[#0F172A] border-2 border-[#176B3A] shadow-md flex items-center justify-center">
                {!cameraError ? (
                  <video
                    ref={videoRef}
                    autoPlay
                    playsInline
                    muted
                    className="w-full h-full object-cover scale-x-[-1]"
                  />
                ) : (
                  <div className="p-6 text-center text-white space-y-3">
                    <Camera className="h-10 w-10 mx-auto opacity-85" />
                    <div className="flex flex-col gap-2 items-center">
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => setCameraAttemptKey((k) => k + 1)}
                      >
                        <RefreshCw className="h-4 w-4" />
                        Retry Camera Permission
                      </Button>
                      <label className="inline-flex items-center justify-center gap-2 rounded-[8px] bg-[#B6191A] px-4 py-2.5 text-[13px] font-semibold text-white cursor-pointer hover:bg-[#991516] transition-colors">
                        <span>Take / Upload Photo</span>
                        <input
                          type="file"
                          accept="image/*"
                          capture="user"
                          onChange={handleSelfieFileUpload}
                          className="hidden"
                        />
                      </label>
                    </div>
                  </div>
                )}

                {!cameraError && (
                  <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                    <div className="w-48 h-64 border-2 border-dashed border-white/85 rounded-full" />
                  </div>
                )}
              </div>
            </main>

            <footer className="flex flex-col items-center gap-2 pt-1">
              {!cameraError && (
                <>
                  <button
                    type="button"
                    onClick={captureFromVideo}
                    aria-label="Capture Selfie"
                    className="w-16 h-16 rounded-full bg-[#B6191A] text-white border-4 border-[#FEE2E2] shadow-md flex items-center justify-center hover:bg-[#991516] active:scale-95 transition-transform cursor-pointer"
                  >
                    <Camera className="h-7 w-7" aria-hidden="true" />
                  </button>
                  <span className="text-[12px] font-semibold text-[#475569]">
                    Tap to capture selfie
                  </span>
                </>
              )}
            </footer>
          </>
        )}

        {/* Selfie Preview & Retake */}
        {screen === 'SELFIE_PREVIEW' && selfieDataUrl && (
          <>
            {renderProgressHeader(getStepNumber('SELFIE'), 'SELFIE_CAPTURE', 'Back to camera')}
            <main className="flex flex-col gap-4 flex-1">
              <section className="flex flex-col gap-1">
                <h1 className="font-headline text-[25px] font-bold leading-tight text-[#176B3A]">
                  Review your selfie
                </h1>
                <p className="text-[14px] text-[#475569]">
                  Confirm your photo is clear before submitting your attendance.
                </p>
              </section>

              {stepError && <ErrorBanner title="Submission Failed" message={stepError} />}

              <div className="relative w-full aspect-[3/4] rounded-[16px] overflow-hidden border border-[#CBD5E1] bg-[#0F172A] shadow-sm">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={selfieDataUrl}
                  alt="Captured student check-in selfie preview"
                  className="w-full h-full object-cover"
                />
              </div>
            </main>

            <footer className="flex flex-col gap-2.5 pt-1">
              <Button
                variant="success"
                size="lg"
                onClick={() => void submitFinalCheckIn()}
                className="w-full"
              >
                <CheckCircle2 className="h-5 w-5" />
                {manualReviewRequested
                  ? 'Submit for Manual Verification'
                  : 'Confirm & Submit Attendance'}
              </Button>
              <Button
                variant="secondary"
                size="lg"
                onClick={() => {
                  setSelfieDataUrl(null);
                  setScreen('SELFIE_CAPTURE');
                }}
                className="w-full"
              >
                <RotateCcw className="h-4 w-4" />
                Retake Photo
              </Button>
            </footer>
          </>
        )}

        {/* Attendance Submission Spinner */}
        {screen === 'SUBMITTING' && (
          <>
            <div />
            <main className="flex flex-col items-center justify-center text-center gap-4">
              <div className="w-16 h-16 rounded-full bg-[#FFF2C6] text-[#176B3A] flex items-center justify-center">
                <Loader2 className="h-8 w-8 animate-spin" aria-hidden="true" />
              </div>
              <h1 className="font-headline text-[22px] font-bold text-[#176B3A]">
                Recording your attendance
              </h1>
              <p className="text-[14px] text-[#475569] max-w-xs">
                Validating your passkey verification and uploading selfie evidence...
              </p>
            </main>
            <div />
          </>
        )}

        {/* Step 5 / 9: Final Attendance Confirmation */}
        {screen === 'CONFIRMATION' && submitOutcome && session && (
          <>
            {renderBrandHeader(
              <Badge
                variant={
                  submitOutcome.result === 'PRESENT'
                    ? 'success'
                    : submitOutcome.result === 'LATE'
                      ? 'warning'
                      : 'info'
                }
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                {submitOutcome.result === 'PENDING_REVIEW'
                  ? 'Pending Review'
                  : submitOutcome.result === 'PRESENT'
                    ? 'Present'
                    : 'Late'}
              </Badge>,
            )}

            <main className="flex flex-col gap-5 flex-1">
              <section className="flex flex-col items-center text-center gap-3 pt-2">
                <div
                  className={`w-18 h-18 rounded-full flex items-center justify-center border ${
                    submitOutcome.result === 'PENDING_REVIEW'
                      ? 'bg-[#FEF3C7] text-[#B45309] border-[#FCD34D]'
                      : submitOutcome.result === 'LATE'
                        ? 'bg-[#FEF3C7] text-[#B45309] border-[#FCD34D]'
                        : 'bg-[#DCFCE7] text-[#15803D] border-[#86EFAC]'
                  }`}
                >
                  <CheckCircle2 className="h-10 w-10" aria-hidden="true" />
                </div>
                <h1 className="font-headline text-[26px] font-bold leading-tight text-[#176B3A]">
                  {submitOutcome.result === 'PENDING_REVIEW'
                    ? 'Manual Review Submitted'
                    : 'Attendance Recorded'}
                </h1>
                <p className="text-[14px] text-[#475569]">
                  {submitOutcome.result === 'PENDING_REVIEW'
                    ? 'Your check-in evidence has been queued for lecturer review.'
                    : `Your attendance for ${session.course.code} has been confirmed and recorded.`}
                </p>
              </section>

              <Card className="p-5 rounded-[16px] flex flex-col gap-3 border-t-[4px] border-t-[#15803D]">
                <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#E2E8F0]">
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-[#64748B]">
                      Confirmation Reference
                    </p>
                    <p className="font-mono text-[15px] font-bold text-[#176B3A] tabular-nums">
                      {submitOutcome.confirmationReference ??
                        `CASE-${submitOutcome.attemptId?.slice(0, 8).toUpperCase()}`}
                    </p>
                  </div>
                  <Badge
                    variant={
                      submitOutcome.result === 'PRESENT'
                        ? 'success'
                        : submitOutcome.result === 'LATE'
                          ? 'warning'
                          : 'info'
                    }
                  >
                    {submitOutcome.result === 'PENDING_REVIEW'
                      ? 'Pending Review'
                      : submitOutcome.result === 'PRESENT'
                        ? 'Present'
                        : 'Late'}
                  </Badge>
                </div>

                <div className="flex items-center justify-between gap-2 text-[13px]">
                  <span className="font-semibold text-[#475569]">Student Name</span>
                  <span className="font-semibold text-[#0F172A]">
                    {eligibility?.student?.fullName}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 text-[13px]">
                  <span className="font-semibold text-[#475569]">Student ID</span>
                  <span className="font-mono font-semibold text-[#176B3A] tabular-nums">
                    {eligibility?.student?.studentNumber}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 text-[13px]">
                  <span className="font-semibold text-[#475569]">Course</span>
                  <span className="font-semibold text-[#0F172A] text-right">
                    {session.course.code} · {session.course.title}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 text-[13px]">
                  <span className="font-semibold text-[#475569]">Venue</span>
                  <span className="text-[#0F172A]">{session.venue?.name ?? 'Main Hall'}</span>
                </div>
                <div className="flex items-center justify-between gap-2 text-[13px]">
                  <span className="font-semibold text-[#475569]">Date &amp; Time</span>
                  <span className="font-mono text-[12px] text-[#0F172A] tabular-nums">
                    {formatFullTime(submitOutcome.checkedInAt)}
                  </span>
                </div>

                <div className="pt-3 border-t border-[#E2E8F0] flex flex-wrap gap-2">
                  {submitOutcome.checks?.passkeyVerified && (
                    <Badge variant="success">
                      <Fingerprint className="h-3.5 w-3.5" />
                      Passkey Verified
                    </Badge>
                  )}
                  {session.requireLocation && (
                    <Badge variant={submitOutcome.checks?.locationVerified ? 'info' : 'warning'}>
                      <MapPin className="h-3.5 w-3.5" />
                      {submitOutcome.checks?.locationVerified ? 'Geofence Verified' : 'Manual GPS Review'}
                    </Badge>
                  )}
                  {submitOutcome.checks?.selfieCaptured && (
                    <Badge variant="navy">
                      <Camera className="h-3.5 w-3.5" />
                      Selfie Evidence
                    </Badge>
                  )}
                </div>
              </Card>
            </main>

            <footer className="pt-2 text-center space-y-3">
              {submitOutcome.studentAccessToken && submitOutcome.checks?.passkeyVerified && (
                <Link
                  href={`/student/history?returnTo=${encodeURIComponent(`/check-in/${sessionToken}`)}`}
                  className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#176B3A] px-4 py-3 text-[14px] font-semibold text-white shadow-lg shadow-[#0C3B20]/15 transition hover:bg-[#14532D]"
                >
                  View Attendance History
                  <ArrowRight className="h-4 w-4" />
                </Link>
              )}
              <p className="text-[13px] font-semibold text-[#15803D]">
                Check-in complete. You may close this tab or return to your history.
              </p>
              <p className="text-[11px] text-[#64748B]">
                Catholic University of Ghana · Verified Attendance Receipt
              </p>
            </footer>
          </>
        )}
      </div>
    </div>
  );
}
