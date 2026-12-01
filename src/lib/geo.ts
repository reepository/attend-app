const EARTH_RADIUS_METERS = 6_371_000;

const toRadians = (degrees: number): number => (degrees * Math.PI) / 180;

/**
 * Computes the great-circle distance in meters between two WGS84 coordinates
 * using the Haversine formula.
 */
export const calculateHaversineDistanceMeters = (
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number => {
  const phi1 = toRadians(lat1);
  const phi2 = toRadians(lat2);
  const deltaPhi = toRadians(lat2 - lat1);
  const deltaLambda = toRadians(lng2 - lng1);

  const a =
    Math.sin(deltaPhi / 2) ** 2 +
    Math.cos(phi1) * Math.cos(phi2) * Math.sin(deltaLambda / 2) ** 2;

  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_METERS * c;
};

/**
 * Parses an IPv4 address into a 32-bit unsigned integer, or null if invalid.
 */
const ipv4ToInt = (ip: string): number | null => {
  const clean = ip.startsWith('::ffff:') ? ip.slice(7) : ip;
  const parts = clean.split('.');
  if (parts.length !== 4) return null;

  let result = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const num = Number(part);
    if (num < 0 || num > 255) return null;
    result = (result << 8) | num;
  }
  return result >>> 0;
};

/**
 * Checks whether a client IP matches a comma-separated list of IPv4 CIDRs or exact IPs.
 */
export const isIpAllowed = (
  clientIp: string | null | undefined,
  allowedCidrsRaw: string | null | undefined
): boolean => {
  if (!clientIp || !allowedCidrsRaw) return false;

  const entries = allowedCidrsRaw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  if (entries.length === 0) return false;

  const normalizedClientIp = clientIp.startsWith('::ffff:')
    ? clientIp.slice(7)
    : clientIp;
  const clientInt = ipv4ToInt(normalizedClientIp);

  for (const entry of entries) {
    if (entry === normalizedClientIp || entry === clientIp) {
      return true;
    }

    if (entry.includes('/') && clientInt !== null) {
      const [baseIp, prefixStr] = entry.split('/');
      const baseInt = ipv4ToInt(baseIp);
      const prefix = Number(prefixStr);

      if (baseInt !== null && Number.isInteger(prefix) && prefix >= 0 && prefix <= 32) {
        const mask = prefix === 0 ? 0 : (~0 << (32 - prefix)) >>> 0;
        if ((clientInt & mask) === (baseInt & mask)) {
          return true;
        }
      }
    }
  }

  return false;
};

/**
 * Extracts the trusted client IP from Vercel edge headers or Astro clientAddress.
 */
export const getTrustedClientIp = (
  request: Request,
  clientAddress?: string
): string => {
  const vercelIp = request.headers.get('x-vercel-forwarded-for');
  if (vercelIp) {
    return vercelIp.split(',')[0].trim();
  }
  return clientAddress || '';
};

export interface GeofenceSettings {
  geofenceEnabled: boolean;
  latitude: number | null;
  longitude: number | null;
  radiusMeters: number;
  maxGPSAccuracyMeters: number;
  allowedIpCidrs?: string | null;
}

export interface LocationVerificationInput {
  latitude?: number | null;
  longitude?: number | null;
  accuracyMeters?: number | null;
  clientIp?: string | null;
  allowOffsite: boolean;
  settings: GeofenceSettings;
}

export interface LocationVerificationResult {
  allowed: boolean;
  distanceMeters: number | null;
  viaIpAllowlist: boolean;
  code:
    | 'OK'
    | 'OFFSITE_EXEMPT'
    | 'GEOFENCE_DISABLED'
    | 'IP_ALLOWLISTED'
    | 'MISSING_COORDINATES'
    | 'POOR_ACCURACY'
    | 'OUTSIDE_RADIUS'
    | 'OFFICE_NOT_CONFIGURED';
  message: string;
}

/**
 * Server-side multi-layer geofence verification:
 * 1. Exempt if employee has allowOffsite = true or geofencing is disabled.
 * 2. Allow if client IP matches ALLOWED_IP_CIDRS (office Wi-Fi fallback).
 * 3. Require valid GPS coordinates and accuracy <= maxGPSAccuracyMeters.
 * 4. Verify Haversine distance <= radiusMeters.
 */
export const verifyOfficeLocation = (
  input: LocationVerificationInput
): LocationVerificationResult => {
  const { settings, allowOffsite } = input;

  const hasCoords =
    typeof input.latitude === 'number' &&
    Number.isFinite(input.latitude) &&
    typeof input.longitude === 'number' &&
    Number.isFinite(input.longitude) &&
    input.latitude >= -90 &&
    input.latitude <= 90 &&
    input.longitude >= -180 &&
    input.longitude <= 180;

  const computedDistance =
    hasCoords &&
    settings.latitude !== null &&
    settings.longitude !== null
      ? Math.round(
          calculateHaversineDistanceMeters(
            input.latitude!,
            input.longitude!,
            settings.latitude,
            settings.longitude
          )
        )
      : null;

  if (allowOffsite) {
    return {
      allowed: true,
      distanceMeters: computedDistance,
      viaIpAllowlist: false,
      code: 'OFFSITE_EXEMPT',
      message: 'Offsite check-in permitted for this employee.',
    };
  }

  if (!settings.geofenceEnabled) {
    return {
      allowed: true,
      distanceMeters: computedDistance,
      viaIpAllowlist: false,
      code: 'GEOFENCE_DISABLED',
      message: 'Geofencing is currently disabled.',
    };
  }

  if (isIpAllowed(input.clientIp, settings.allowedIpCidrs)) {
    return {
      allowed: true,
      distanceMeters: computedDistance,
      viaIpAllowlist: true,
      code: 'IP_ALLOWLISTED',
      message: 'Verified via office network IP allowlist.',
    };
  }

  if (settings.latitude === null || settings.longitude === null) {
    return {
      allowed: false,
      distanceMeters: null,
      viaIpAllowlist: false,
      code: 'OFFICE_NOT_CONFIGURED',
      message: 'Office coordinates are not configured yet. Please contact an admin.',
    };
  }

  if (!hasCoords) {
    return {
      allowed: false,
      distanceMeters: null,
      viaIpAllowlist: false,
      code: 'MISSING_COORDINATES',
      message:
        'Location permission is required. Please enable Location Services in your browser and retry.',
    };
  }

  if (
    typeof input.accuracyMeters !== 'number' ||
    !Number.isFinite(input.accuracyMeters) ||
    input.accuracyMeters > settings.maxGPSAccuracyMeters
  ) {
    return {
      allowed: false,
      distanceMeters: computedDistance,
      viaIpAllowlist: false,
      code: 'POOR_ACCURACY',
      message: `GPS accuracy (${Math.round(input.accuracyMeters ?? 999)}m) is too low. Move near a window or connect to office Wi-Fi.`,
    };
  }

  if (computedDistance !== null && computedDistance > settings.radiusMeters) {
    return {
      allowed: false,
      distanceMeters: computedDistance,
      viaIpAllowlist: false,
      code: 'OUTSIDE_RADIUS',
      message: `Outside office area (${computedDistance}m away; allowed radius is ${settings.radiusMeters}m).`,
    };
  }

  return {
    allowed: true,
    distanceMeters: computedDistance,
    viaIpAllowlist: false,
    code: 'OK',
    message: `Inside office zone (${computedDistance ?? 0}m from office).`,
  };
};

