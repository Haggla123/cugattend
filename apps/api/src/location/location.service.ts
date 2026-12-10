import { Injectable } from '@nestjs/common';
import { evaluateGeofence, haversineDistanceMeters } from '@cugattend/shared';

export interface LocationEvidence {
  latitude?: number;
  longitude?: number;
  accuracyMeters?: number;
}

export interface VenueAnchor {
  latitude?: number | null;
  longitude?: number | null;
  geoRadiusMeters?: number | null;
  maxAccuracyMeters?: number | null;
  calibrationStatus?: string | null;
}

export interface LocationResult {
  verified: boolean;
  distanceMeters: number | null;
  effectiveRadiusMeters: number;
  accuracyMeters: number | null;
  reason?: string;
  summary: string;
}

export function haversineMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  return haversineDistanceMeters(lat1, lon1, lat2, lon2);
}

/**
 * Location is a verification *signal*, not proof of presence.
 */
@Injectable()
export class LocationService {
  verify(evidence: LocationEvidence, anchor: VenueAnchor | null): LocationResult {
    const evalResult = evaluateGeofence({
      studentLat: evidence.latitude,
      studentLon: evidence.longitude,
      accuracyMeters: evidence.accuracyMeters,
      venueLat: anchor?.latitude,
      venueLon: anchor?.longitude,
      geoRadiusMeters: anchor?.geoRadiusMeters ?? 45,
      maxAccuracyMeters: anchor?.maxAccuracyMeters ?? 80,
      venueCalibrated: Boolean(
        anchor &&
          anchor.calibrationStatus === 'CALIBRATED' &&
          anchor.latitude != null &&
          anchor.longitude != null &&
          anchor.geoRadiusMeters != null,
      ),
    });
    return {
      verified: evalResult.verified,
      distanceMeters: evalResult.distanceMeters,
      effectiveRadiusMeters: evalResult.effectiveRadiusMeters,
      accuracyMeters: evalResult.accuracyMeters,
      reason: evalResult.reason,
      summary: evalResult.summary,
    };
  }
}
