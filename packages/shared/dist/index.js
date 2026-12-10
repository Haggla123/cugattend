"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.CUG_STATUS_LABELS = void 0;
exports.haversineDistanceMeters = haversineDistanceMeters;
exports.evaluateGeofence = evaluateGeofence;
function haversineDistanceMeters(lat1, lon1, lat2, lon2) {
    const R = 6_371_000;
    const toRad = (deg) => (deg * Math.PI) / 180;
    const dLat = toRad(lat2 - lat1);
    const dLon = toRad(lon2 - lon1);
    const a = Math.sin(dLat / 2) ** 2 +
        Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(a));
}
function evaluateGeofence(params) {
    const radius = params.geoRadiusMeters ?? 45;
    const maxAccuracy = params.maxAccuracyMeters ?? 80;
    if (params.studentLat == null ||
        params.studentLon == null ||
        params.venueLat == null ||
        params.venueLon == null) {
        return {
            verified: false,
            distanceMeters: null,
            effectiveRadiusMeters: radius,
            accuracyMeters: params.accuracyMeters ?? null,
            reason: 'MISSING_COORDINATES',
            summary: 'GPS coordinates or venue anchor coordinates are missing.',
        };
    }
    const distance = Math.round(haversineDistanceMeters(params.studentLat, params.studentLon, params.venueLat, params.venueLon));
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
exports.CUG_STATUS_LABELS = {
    PRESENT: 'Present',
    LATE: 'Late',
    ABSENT: 'Absent',
    EXCUSED: 'Excused',
    NOT_CHECKED_IN: 'Not Checked In',
    VERIFIED: 'Verified',
    PENDING_REVIEW: 'Pending Review',
    REJECTED: 'Rejected',
};
