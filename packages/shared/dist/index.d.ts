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
    reason?: 'VENUE_NOT_CALIBRATED' | 'MISSING_COORDINATES' | 'MISSING_GPS_ACCURACY' | 'POOR_GPS_ACCURACY' | 'OUTSIDE_RADIUS';
    summary: string;
}
export declare function haversineDistanceMeters(lat1: number, lon1: number, lat2: number, lon2: number): number;
export declare function evaluateGeofence(params: {
    studentLat?: number | null;
    studentLon?: number | null;
    accuracyMeters?: number | null;
    venueLat?: number | null;
    venueLon?: number | null;
    geoRadiusMeters?: number | null;
    maxAccuracyMeters?: number;
    venueCalibrated?: boolean;
}): GeofenceEvaluation;
export declare const CUG_STATUS_LABELS: Record<AttendanceFinalStatus | 'NOT_CHECKED_IN' | VerificationState, string>;
