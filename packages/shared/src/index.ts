export type UserRoleName = 'ADMIN' | 'ICT_ADMIN' | 'LECTURER' | 'STUDENT';

export type AttendanceFinalStatus = 'PRESENT' | 'LATE' | 'ABSENT' | 'EXCUSED';
export type VerificationState = 'VERIFIED' | 'PENDING_REVIEW' | 'REJECTED';
export type SessionStatus = 'SCHEDULED' | 'OPEN' | 'CLOSED' | 'CANCELLED';

export type DeviceStatus = 'PENDING' | 'ACTIVE' | 'REVOKED' | 'REPLACED';
export type ReplacementType = 'NORMAL' | 'LOST_COMPROMISED';
export type ReplacementStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'COMPLETED' | 'CANCELLED';

export interface GeofenceEvaluation {
  verified: boolean;
  distanceMeters: number | null;
  effectiveRadiusMeters: number;
  accuracyMeters: number | null;
  reason?: 'MISSING_COORDINATES' | 'POOR_GPS_ACCURACY' | 'OUTSIDE_RADIUS';
  summary: string;
}

export function haversineDistanceMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  const R = 6_371_000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

export function evaluateGeofence(params: {
  studentLat?: number | null;
  studentLon?: number | null;
  accuracyMeters?: number | null;
  venueLat?: number | null;
  venueLon?: number | null;
  geoRadiusMeters?: number | null;
  maxAccuracyMeters?: number;
}): GeofenceEvaluation {
  const radius = params.geoRadiusMeters ?? 45;
  const maxAccuracy = params.maxAccuracyMeters ?? 80;

  if (
    params.studentLat == null ||
    params.studentLon == null ||
    params.venueLat == null ||
    params.venueLon == null
  ) {
    return {
      verified: false,
      distanceMeters: null,
      effectiveRadiusMeters: radius,
      accuracyMeters: params.accuracyMeters ?? null,
      reason: 'MISSING_COORDINATES',
      summary: 'GPS coordinates or venue anchor coordinates are missing.',
    };
  }

  const distance = Math.round(
    haversineDistanceMeters(
      params.studentLat,
      params.studentLon,
      params.venueLat,
      params.venueLon,
    ),
  );

  if (params.accuracyMeters != null && params.accuracyMeters > maxAccuracy) {
    return {
      verified: false,
      distanceMeters: distance,
      effectiveRadiusMeters: radius,
      accuracyMeters: Math.round(params.accuracyMeters),
      reason: 'POOR_GPS_ACCURACY',
      summary: `GPS accuracy (±${Math.round(params.accuracyMeters)}m) exceeds ${maxAccuracy}m limit.`,
    };
  }

  // Allow small GPS accuracy slack capped at 15m so indoor lecture hall GPS jitter doesn't over-reject
  const slack = Math.min(15, Math.round((params.accuracyMeters ?? 0) * 0.25));
  const verified = distance <= radius + slack;

  return {
    verified,
    distanceMeters: distance,
    effectiveRadiusMeters: radius,
    accuracyMeters: params.accuracyMeters != null ? Math.round(params.accuracyMeters) : null,
    reason: verified ? undefined : 'OUTSIDE_RADIUS',
    summary: verified
      ? `Inside lecture hall zone (${distance}m from venue center, limit ${radius}m).`
      : `Outside lecture hall zone (${distance}m away; required within ${radius}m).`,
  };
}

export const CUG_STATUS_LABELS: Record<AttendanceFinalStatus | 'NOT_CHECKED_IN' | VerificationState, string> = {
  PRESENT: 'Present',
  LATE: 'Late',
  ABSENT: 'Absent',
  EXCUSED: 'Excused',
  NOT_CHECKED_IN: 'Not Checked In',
  VERIFIED: 'Verified',
  PENDING_REVIEW: 'Pending Review',
  REJECTED: 'Rejected',
};
