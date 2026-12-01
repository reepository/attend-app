import { describe, expect, it } from 'vitest';
import { calculateOvertime } from '@/lib/overtime';

const baseShift = {
  scheduledStartUTC: new Date('2026-12-01T01:00:00Z'), // 08:00 WIB
  scheduledEndUTC: new Date('2026-12-01T10:00:00Z'), // 17:00 WIB
};

describe('Overtime Policy Engine', () => {
  it('ignores overtime below minimum threshold', () => {
    const res = calculateOvertime({
      ...baseShift,
      clockInAt: new Date('2026-12-01T01:00:00Z'),
      clockOutAt: new Date('2026-12-01T10:10:00Z'), // +10m
      config: { mode: 'AUTO', minThresholdMinutes: 15, roundingMinutes: 15 },
    });

    expect(res.regularMinutes).toBe(540);
    expect(res.rawOvertimeMinutes).toBe(10);
    expect(res.approvedOvertimeMinutes).toBe(0);
    expect(res.overtimeStatus).toBe('NONE');
  });

  it('rounds down and auto-approves in AUTO mode', () => {
    const res = calculateOvertime({
      ...baseShift,
      clockInAt: new Date('2026-12-01T01:00:00Z'),
      clockOutAt: new Date('2026-12-01T10:40:00Z'), // +40m -> rounds to 30m
      config: { mode: 'AUTO', minThresholdMinutes: 15, roundingMinutes: 15 },
    });

    expect(res.rawOvertimeMinutes).toBe(40);
    expect(res.roundedOvertimeMinutes).toBe(30);
    expect(res.approvedOvertimeMinutes).toBe(30);
    expect(res.overtimeStatus).toBe('APPROVED');
  });

  it('requires allowOvertime=true in PRE_APPROVED mode', () => {
    const denied = calculateOvertime({
      ...baseShift,
      clockInAt: new Date('2026-12-01T01:00:00Z'),
      clockOutAt: new Date('2026-12-01T11:00:00Z'),
      allowOvertime: false,
      config: { mode: 'PRE_APPROVED', minThresholdMinutes: 15, roundingMinutes: 15 },
    });
    expect(denied.overtimeStatus).toBe('NONE');
    expect(denied.approvedOvertimeMinutes).toBe(0);

    const approved = calculateOvertime({
      ...baseShift,
      clockInAt: new Date('2026-12-01T01:00:00Z'),
      clockOutAt: new Date('2026-12-01T11:00:00Z'),
      allowOvertime: true,
      config: { mode: 'PRE_APPROVED', minThresholdMinutes: 15, roundingMinutes: 15 },
    });
    expect(approved.overtimeStatus).toBe('APPROVED');
    expect(approved.approvedOvertimeMinutes).toBe(60);
  });

  it('marks overtime as PENDING in MANUAL_APPROVAL mode', () => {
    const res = calculateOvertime({
      ...baseShift,
      clockInAt: new Date('2026-12-01T01:00:00Z'),
      clockOutAt: new Date('2026-12-01T10:45:00Z'),
      config: { mode: 'MANUAL_APPROVAL', minThresholdMinutes: 15, roundingMinutes: 15 },
    });

    expect(res.rawOvertimeMinutes).toBe(45);
    expect(res.approvedOvertimeMinutes).toBe(0);
    expect(res.overtimeStatus).toBe('PENDING');
  });
});

