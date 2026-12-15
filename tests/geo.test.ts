import { describe, expect, it } from 'vitest';
import {
  calculateHaversineDistanceMeters,
  isIpAllowed,
  verifyOfficeLocation,
} from '@/features/attendance/services/geo';

const baseSettings = {
  geofenceEnabled: true,
  latitude: -6.9175,
  longitude: 107.6191,
  radiusMeters: 100,
  maxGPSAccuracyMeters: 100,
  allowedIpCidrs: '203.0.113.10, 198.51.100.0/24',
};

describe('Geofence & Location Verification', () => {
  it('calculates ~0m for identical coordinates', () => {
    const dist = calculateHaversineDistanceMeters(-6.9175, 107.6191, -6.9175, 107.6191);
    expect(dist).toBe(0);
  });

  it('allows a punch inside the office radius with good GPS accuracy', () => {
    const result = verifyOfficeLocation({
      latitude: -6.9176,
      longitude: 107.6192,
      accuracyMeters: 25,
      allowOffsite: false,
      settings: baseSettings,
    });

    expect(result.allowed).toBe(true);
    expect(result.code).toBe('OK');
    expect(result.distanceMeters).toBeLessThanOrEqual(100);
  });

  it('rejects a punch outside the office radius', () => {
    const result = verifyOfficeLocation({
      latitude: -6.925,
      longitude: 107.625,
      accuracyMeters: 20,
      allowOffsite: false,
      settings: baseSettings,
    });

    expect(result.allowed).toBe(false);
    expect(result.code).toBe('OUTSIDE_RADIUS');
  });

  it('rejects coarse GPS readings exceeding maxGPSAccuracyMeters', () => {
    const result = verifyOfficeLocation({
      latitude: -6.9175,
      longitude: 107.6191,
      accuracyMeters: 250,
      allowOffsite: false,
      settings: baseSettings,
    });

    expect(result.allowed).toBe(false);
    expect(result.code).toBe('POOR_ACCURACY');
  });

  it('allows punches via office IP CIDR allowlist even without GPS', () => {
    expect(isIpAllowed('198.51.100.42', baseSettings.allowedIpCidrs)).toBe(true);
    expect(isIpAllowed('192.0.2.1', baseSettings.allowedIpCidrs)).toBe(false);

    const result = verifyOfficeLocation({
      clientIp: '198.51.100.42',
      allowOffsite: false,
      settings: baseSettings,
    });

    expect(result.allowed).toBe(true);
    expect(result.code).toBe('IP_ALLOWLISTED');
    expect(result.viaIpAllowlist).toBe(true);
  });

  it('exempts employees with allowOffsite = true', () => {
    const result = verifyOfficeLocation({
      latitude: -6.95,
      longitude: 107.65,
      accuracyMeters: 20,
      allowOffsite: true,
      settings: baseSettings,
    });

    expect(result.allowed).toBe(true);
    expect(result.code).toBe('OFFSITE_EXEMPT');
  });
});

