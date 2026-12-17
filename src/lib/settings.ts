import { asc } from 'drizzle-orm';
import { db } from '@/db';
import { officeSettingTable } from '@/db/schema';
import type { AudioMode } from '@/lib/audio';

export interface EffectiveOfficeSettings {
  id: number | null;
  officeName: string;
  latitude: number | null;
  longitude: number | null;
  radiusMeters: number;
  maxGPSAccuracyMeters: number;
  geofenceEnabled: boolean;
  allowedIpCidrs: string;
  audioMode: AudioMode;
  audioVolume: number;
  earlyClockoutPolicy: 'ALLOW_AND_FLAG' | 'REQUIRE_ADMIN';
  spoofPolicy: 'STRICT_BLOCK' | 'ALLOW_AND_FLAG';
  minAntispoofScore: number;
}

const parseEnvFloat = (val: string | undefined): number | null => {
  if (!val) return null;
  const num = parseFloat(val);
  return Number.isFinite(num) ? num : null;
};

const parseEnvInt = (val: string | undefined, fallback: number): number => {
  if (!val) return fallback;
  const num = parseInt(val, 10);
  return Number.isFinite(num) ? num : fallback;
};

/**
 * Loads office settings from the database, falling back to environment variables.
 */
export const getEffectiveOfficeSettings = async (): Promise<EffectiveOfficeSettings> => {
  const [row] = await db
    .select()
    .from(officeSettingTable)
    .orderBy(asc(officeSettingTable.id))
    .limit(1);

  const envLat = parseEnvFloat(process.env.OFFICE_LATITUDE);
  const envLng = parseEnvFloat(process.env.OFFICE_LONGITUDE);
  const envRadius = parseEnvInt(process.env.OFFICE_RADIUS_METERS, 100);
  const envMaxAcc = parseEnvInt(process.env.MAX_GPS_ACCURACY_METERS, 100);
  const envGeofence = (process.env.GEOFENCE_ENABLED ?? 'true') === 'true';
  const envCidrs = process.env.ALLOWED_IP_CIDRS ?? '';
  const envAudioMode = (process.env.AUDIO_MODE ?? 'CHIMES_ONLY') as AudioMode;
  const envVolume = parseEnvFloat(process.env.AUDIO_VOLUME) ?? 0.8;
  const envEarlyPolicy = (process.env.EARLY_CLOCKOUT_POLICY ?? 'ALLOW_AND_FLAG') as
    | 'ALLOW_AND_FLAG'
    | 'REQUIRE_ADMIN';
  const envSpoofPolicy = (process.env.SPOOF_POLICY ?? 'ALLOW_AND_FLAG') as
    | 'STRICT_BLOCK'
    | 'ALLOW_AND_FLAG';
  const envMinAntispoof = parseEnvFloat(process.env.FACE_MIN_ANTISPOOF_SCORE) ?? 0.65;

  if (!row) {
    return {
      id: null,
      officeName: 'Main Office',
      latitude: envLat,
      longitude: envLng,
      radiusMeters: envRadius,
      maxGPSAccuracyMeters: envMaxAcc,
      geofenceEnabled: envGeofence,
      allowedIpCidrs: envCidrs,
      audioMode: envAudioMode,
      audioVolume: envVolume,
      earlyClockoutPolicy: envEarlyPolicy,
      spoofPolicy: envSpoofPolicy,
      minAntispoofScore: envMinAntispoof,
    };
  }

  return {
    id: row.id,
    officeName: row.officeName,
    latitude: row.latitude ?? envLat,
    longitude: row.longitude ?? envLng,
    radiusMeters: row.radiusMeters ?? envRadius,
    maxGPSAccuracyMeters: row.maxGPSAccuracyMeters ?? envMaxAcc,
    geofenceEnabled: row.geofenceEnabled ?? envGeofence,
    allowedIpCidrs: row.allowedIpCidrs ?? envCidrs,
    audioMode: row.audioMode ?? envAudioMode,
    audioVolume: envVolume,
    earlyClockoutPolicy: row.earlyClockoutPolicy ?? envEarlyPolicy,
    spoofPolicy: row.spoofPolicy ?? envSpoofPolicy,
    minAntispoofScore: row.minAntispoofScore ?? envMinAntispoof,
  };
};

