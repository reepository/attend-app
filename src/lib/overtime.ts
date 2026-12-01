export type OvertimeMode = 'AUTO' | 'PRE_APPROVED' | 'MANUAL_APPROVAL';
export type OvertimeStatus = 'NONE' | 'PENDING' | 'APPROVED' | 'REJECTED';

export interface OvertimeConfig {
  mode: OvertimeMode;
  minThresholdMinutes: number;
  roundingMinutes: number;
}

export const getOvertimeConfig = (): OvertimeConfig => {
  const rawMode =
    import.meta.env?.OVERTIME_MODE ??
    process.env.OVERTIME_MODE ??
    'MANUAL_APPROVAL';

  const mode: OvertimeMode =
    rawMode === 'AUTO' || rawMode === 'PRE_APPROVED' || rawMode === 'MANUAL_APPROVAL'
      ? rawMode
      : 'MANUAL_APPROVAL';

  const minThresholdMinutes = parseInt(
    import.meta.env?.OVERTIME_MIN_THRESHOLD_MINUTES ??
      process.env.OVERTIME_MIN_THRESHOLD_MINUTES ??
      '15',
    10
  );

  const roundingMinutes = parseInt(
    import.meta.env?.OVERTIME_ROUNDING_MINUTES ??
      process.env.OVERTIME_ROUNDING_MINUTES ??
      '15',
    10
  );

  return {
    mode,
    minThresholdMinutes: Number.isFinite(minThresholdMinutes) ? minThresholdMinutes : 15,
    roundingMinutes:
      Number.isFinite(roundingMinutes) && roundingMinutes > 0 ? roundingMinutes : 15,
  };
};

export interface OvertimeCalculationInput {
  clockInAt: Date;
  clockOutAt: Date;
  scheduledStartUTC: Date;
  scheduledEndUTC: Date;
  allowOvertime?: boolean | null;
  maxOvertimeMinutes?: number | null;
  config?: OvertimeConfig;
}

export interface OvertimeCalculationResult {
  regularMinutes: number;
  rawOvertimeMinutes: number;
  roundedOvertimeMinutes: number;
  approvedOvertimeMinutes: number;
  overtimeStatus: OvertimeStatus;
}

/**
 * Computes regular worked minutes and applies the configured overtime policy
 * (AUTO | PRE_APPROVED | MANUAL_APPROVAL) with minimum threshold & rounding.
 */
export const calculateOvertime = (
  input: OvertimeCalculationInput
): OvertimeCalculationResult => {
  const config = input.config ?? getOvertimeConfig();
  const maxCap = input.maxOvertimeMinutes ?? 180;

  const effectiveStartMs = Math.max(
    input.clockInAt.getTime(),
    input.scheduledStartUTC.getTime()
  );
  const effectiveRegularEndMs = Math.min(
    input.clockOutAt.getTime(),
    input.scheduledEndUTC.getTime()
  );

  const regularMinutes = Math.max(
    0,
    Math.floor((effectiveRegularEndMs - effectiveStartMs) / 60000)
  );

  const uncappedOvertime = Math.max(
    0,
    Math.floor((input.clockOutAt.getTime() - input.scheduledEndUTC.getTime()) / 60000)
  );
  const rawOvertimeMinutes = Math.min(uncappedOvertime, maxCap);

  if (rawOvertimeMinutes < config.minThresholdMinutes) {
    return {
      regularMinutes,
      rawOvertimeMinutes,
      roundedOvertimeMinutes: 0,
      approvedOvertimeMinutes: 0,
      overtimeStatus: 'NONE',
    };
  }

  const roundedOvertimeMinutes =
    Math.floor(rawOvertimeMinutes / config.roundingMinutes) * config.roundingMinutes;

  if (roundedOvertimeMinutes <= 0) {
    return {
      regularMinutes,
      rawOvertimeMinutes,
      roundedOvertimeMinutes: 0,
      approvedOvertimeMinutes: 0,
      overtimeStatus: 'NONE',
    };
  }

  if (config.mode === 'AUTO') {
    return {
      regularMinutes,
      rawOvertimeMinutes,
      roundedOvertimeMinutes,
      approvedOvertimeMinutes: roundedOvertimeMinutes,
      overtimeStatus: 'APPROVED',
    };
  }

  if (config.mode === 'PRE_APPROVED') {
    if (input.allowOvertime) {
      return {
        regularMinutes,
        rawOvertimeMinutes,
        roundedOvertimeMinutes,
        approvedOvertimeMinutes: roundedOvertimeMinutes,
        overtimeStatus: 'APPROVED',
      };
    }

    return {
      regularMinutes,
      rawOvertimeMinutes,
      roundedOvertimeMinutes,
      approvedOvertimeMinutes: 0,
      overtimeStatus: 'NONE',
    };
  }

  // MANUAL_APPROVAL
  return {
    regularMinutes,
    rawOvertimeMinutes,
    roundedOvertimeMinutes,
    approvedOvertimeMinutes: 0,
    overtimeStatus: 'PENDING',
  };
};

