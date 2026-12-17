import { and, asc, eq, gt, lte } from 'drizzle-orm';
import { db } from '@/db';
import {
  attendanceLogsTable,
  employeeShiftsTable,
  shiftsTable,
} from '@/db/schema';
import { calculateOvertime } from '@/lib/overtime';

export const getBusinessTimezone = (): string =>
  process.env.BUSINESS_TIMEZONE ?? 'Asia/Jakarta';

export const getCheckinEarlyMinutes = (): number =>
  parseInt(process.env.CHECKIN_EARLY_WINDOW_MINUTES ?? '60', 10);

export const getCheckoutLateMinutes = (): number =>
  parseInt(process.env.CHECKOUT_LATE_WINDOW_MINUTES ?? '180', 10);

export const getPunchDebounceSeconds = (): number =>
  parseInt(process.env.PUNCH_DEBOUNCE_SECONDS ?? '120', 10);

/**
 * Formats a Date object as YYYY-MM-DD in the configured BUSINESS_TIMEZONE.
 */
export const formatBusinessDate = (
  date: Date = new Date(),
  timeZone: string = getBusinessTimezone()
): string => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);

  const year = parts.find((p) => p.type === 'year')?.value;
  const month = parts.find((p) => p.type === 'month')?.value;
  const day = parts.find((p) => p.type === 'day')?.value;

  return `${year}-${month}-${day}`;
};

/**
 * Converts a local date ("YYYY-MM-DD") and time ("HH:MM" or "HH:MM:SS")
 * in the given IANA timezone (e.g. "Asia/Jakarta") into a UTC Date instance.
 */
export const localDateTimeToUtc = (
  dateStr: string,
  timeStr: string,
  timeZone: string = getBusinessTimezone()
): Date => {
  const [year, month, day] = dateStr.split('-').map(Number);
  const [hour = 0, minute = 0, second = 0] = timeStr.split(':').map(Number);

  const utcGuess = new Date(Date.UTC(year, month - 1, day, hour, minute, second));

  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(utcGuess);

  const tzYear = Number(parts.find((p) => p.type === 'year')?.value);
  const tzMonth = Number(parts.find((p) => p.type === 'month')?.value);
  const tzDay = Number(parts.find((p) => p.type === 'day')?.value);
  let tzHour = Number(parts.find((p) => p.type === 'hour')?.value);
  if (tzHour === 24) tzHour = 0;
  const tzMinute = Number(parts.find((p) => p.type === 'minute')?.value);
  const tzSecond = Number(parts.find((p) => p.type === 'second')?.value);

  const tzAsUtc = Date.UTC(tzYear, tzMonth - 1, tzDay, tzHour, tzMinute, tzSecond);
  const offsetMs = tzAsUtc - utcGuess.getTime();

  return new Date(utcGuess.getTime() - offsetMs);
};

/**
 * Adds whole calendar days to a "YYYY-MM-DD" string.
 */
export const addDaysToDateString = (dateStr: string, days: number): string => {
  const [year, month, day] = dateStr.split('-').map(Number);
  const d = new Date(Date.UTC(year, month - 1, day + days));
  return d.toISOString().slice(0, 10);
};

/**
 * Given a shift template's start/end times and a shiftDate ("YYYY-MM-DD"),
 * returns the exact UTC start and end Date objects (handling overnight shifts).
 */
export const computeShiftUtcBounds = (
  shiftDate: string,
  startTime: string,
  endTime: string,
  crossesMidnight: boolean,
  timeZone: string = getBusinessTimezone()
): { startAtUTC: Date; endAtUTC: Date } => {
  const startAtUTC = localDateTimeToUtc(shiftDate, startTime, timeZone);

  const isOvernight = crossesMidnight || endTime <= startTime;
  const endDateStr = isOvernight ? addDaysToDateString(shiftDate, 1) : shiftDate;
  const endAtUTC = localDateTimeToUtc(endDateStr, endTime, timeZone);

  return { startAtUTC, endAtUTC };
};

export interface PunchInput {
  employeeId: number;
  now?: Date;
  punchSource: 'FACE_KIOSK' | 'FACE_PERSONAL' | 'ADMIN_MANUAL';
  matchConfidence?: number | null;
  antispoofScore?: number | null;
  livenessScore?: number | null;
  flagForSpoofReview?: boolean;
  latitude?: number | null;
  longitude?: number | null;
  distanceMeters?: number | null;
}

export interface PunchResolution {
  ok: boolean;
  action: 'CLOCK_IN' | 'CLOCK_OUT' | 'DEBOUNCED' | 'NO_ACTIVE_SHIFT';
  message: string;
  shiftName?: string;
  punctuality?: 'ON_TIME' | 'LATE' | 'EARLY';
  lateMinutes?: number;
  regularMinutes?: number;
  rawOvertimeMinutes?: number;
  timestamp: Date;
}

/**
 * Core Attendance State Machine:
 * 1. Lazily expires any stale CLOCKED_IN logs past their [end + 3h] window into MISSING_CLOCK_OUT.
 * 2. Enforces 120s punch debounce cooldown.
 * 3. Session-First Priority: checks for an active CLOCKED_IN session to clock out of.
 * 4. Otherwise finds an eligible assigned shift within [start - 1h, end] to clock into.
 */
export const resolveAndRecordPunch = async (
  input: PunchInput
): Promise<PunchResolution> => {
  const now = input.now ?? new Date();
  const earlyWindowMs = getCheckinEarlyMinutes() * 60 * 1000;
  const lateWindowMs = getCheckoutLateMinutes() * 60 * 1000;
  const debounceMs = getPunchDebounceSeconds() * 1000;

  // 1. Inspect existing CLOCKED_IN logs for this employee
  const openLogs = await db
    .select({
      log: attendanceLogsTable,
      shiftName: shiftsTable.name,
      allowOvertime: employeeShiftsTable.allowOvertime,
      maxOvertimeMinutes: employeeShiftsTable.maxOvertimeMinutes,
    })
    .from(attendanceLogsTable)
    .innerJoin(
      employeeShiftsTable,
      eq(attendanceLogsTable.employeeShiftId, employeeShiftsTable.id)
    )
    .innerJoin(shiftsTable, eq(employeeShiftsTable.shiftId, shiftsTable.id))
    .where(
      and(
        eq(attendanceLogsTable.employeeId, input.employeeId),
        eq(attendanceLogsTable.status, 'CLOCKED_IN')
      )
    )
    .orderBy(asc(attendanceLogsTable.scheduledStartUTC));

  let activeOpenSession: (typeof openLogs)[number] | null = null;

  for (const row of openLogs) {
    const checkoutDeadline = new Date(
      row.log.scheduledEndUTC.getTime() + lateWindowMs
    );

    if (now > checkoutDeadline) {
      await db
        .update(attendanceLogsTable)
        .set({
          status: 'MISSING_CLOCK_OUT',
          updatedAt: now,
        })
        .where(eq(attendanceLogsTable.id, row.log.id));
    } else if (!activeOpenSession) {
      activeOpenSession = row;
    }
  }

  // 2. If there is an active CLOCKED_IN session, handle Debounce or CLOCK_OUT
  if (activeOpenSession) {
    const { log, shiftName } = activeOpenSession;

    if (
      log.clockInAt &&
      now.getTime() - log.clockInAt.getTime() < debounceMs
    ) {
      return {
        ok: true,
        action: 'DEBOUNCED',
        shiftName,
        message: 'Clock-in was already recorded moments ago.',
        timestamp: log.clockInAt,
      };
    }

    const clockInTime = log.clockInAt ?? log.scheduledStartUTC;
    const ot = calculateOvertime({
      clockInAt: clockInTime,
      clockOutAt: now,
      scheduledStartUTC: log.scheduledStartUTC,
      scheduledEndUTC: log.scheduledEndUTC,
      allowOvertime: activeOpenSession.allowOvertime,
      maxOvertimeMinutes: activeOpenSession.maxOvertimeMinutes,
    });

    await db
      .update(attendanceLogsTable)
      .set({
        clockOutAt: now,
        clockOutLat: input.latitude ?? null,
        clockOutLng: input.longitude ?? null,
        clockOutDistanceMeters: input.distanceMeters ?? null,
        clockOutAntispoofScore: input.antispoofScore ?? null,
        clockOutLivenessScore: input.livenessScore ?? null,
        ...(input.flagForSpoofReview ? { spoofReviewStatus: 'FLAGGED' as const } : {}),
        status: 'CLOCKED_OUT',
        regularMinutes: ot.regularMinutes,
        rawOvertimeMinutes: ot.rawOvertimeMinutes,
        approvedOvertimeMinutes: ot.approvedOvertimeMinutes,
        overtimeStatus: ot.overtimeStatus,
        updatedAt: now,
      })
      .where(eq(attendanceLogsTable.id, log.id));

    return {
      ok: true,
      action: 'CLOCK_OUT',
      shiftName,
      regularMinutes: ot.regularMinutes,
      rawOvertimeMinutes: ot.rawOvertimeMinutes,
      message: `Clocked out of ${shiftName} (${ot.regularMinutes}m worked).`,
      timestamp: now,
    };
  }

  // 3. Otherwise, find an assigned shift whose check-in window [start - 60m, end] contains `now`
  const latestStartBound = new Date(now.getTime() + earlyWindowMs);

  const candidateShifts = await db
    .select({
      assignment: employeeShiftsTable,
      shift: shiftsTable,
      existingLog: attendanceLogsTable,
    })
    .from(employeeShiftsTable)
    .innerJoin(shiftsTable, eq(employeeShiftsTable.shiftId, shiftsTable.id))
    .leftJoin(
      attendanceLogsTable,
      eq(attendanceLogsTable.employeeShiftId, employeeShiftsTable.id)
    )
    .where(
      and(
        eq(employeeShiftsTable.employeeId, input.employeeId),
        lte(employeeShiftsTable.startAtUTC, latestStartBound),
        gt(employeeShiftsTable.endAtUTC, now)
      )
    )
    .orderBy(asc(employeeShiftsTable.startAtUTC));

  for (const row of candidateShifts) {
    if (row.existingLog) {
      if (
        row.existingLog.clockOutAt &&
        now.getTime() - row.existingLog.clockOutAt.getTime() < debounceMs
      ) {
        return {
          ok: true,
          action: 'DEBOUNCED',
          shiftName: row.shift.name,
          message: 'Clock-out was already recorded moments ago.',
          timestamp: row.existingLog.clockOutAt,
        };
      }
      continue;
    }

    const diffMinutes = Math.floor(
      (now.getTime() - row.assignment.startAtUTC.getTime()) / 60000
    );
    const graceMinutes = row.shift.graceLateMinutes ?? 5;

    let punctuality: 'ON_TIME' | 'LATE' | 'EARLY' = 'ON_TIME';
    let lateMinutes = 0;

    if (diffMinutes < -15) {
      punctuality = 'EARLY';
    } else if (diffMinutes > graceMinutes) {
      punctuality = 'LATE';
      lateMinutes = diffMinutes;
    } else {
      punctuality = 'ON_TIME';
    }

    await db.insert(attendanceLogsTable).values({
      employeeId: input.employeeId,
      employeeShiftId: row.assignment.id,
      scheduledStartUTC: row.assignment.startAtUTC,
      scheduledEndUTC: row.assignment.endAtUTC,
      clockInAt: now,
      clockInLat: input.latitude ?? null,
      clockInLng: input.longitude ?? null,
      clockInDistanceMeters: input.distanceMeters ?? null,
      status: 'CLOCKED_IN',
      punctuality,
      lateMinutes,
      overtimeStatus: 'NONE',
      matchConfidence: input.matchConfidence ?? null,
      clockInAntispoofScore: input.antispoofScore ?? null,
      clockInLivenessScore: input.livenessScore ?? null,
      spoofReviewStatus: input.flagForSpoofReview ? 'FLAGGED' : 'NONE',
      punchSource: input.punchSource,
    });

    return {
      ok: true,
      action: 'CLOCK_IN',
      shiftName: row.shift.name,
      punctuality,
      lateMinutes,
      message:
        punctuality === 'LATE'
          ? `Clocked in to ${row.shift.name} (Late by ${lateMinutes}m).`
          : `Clocked in to ${row.shift.name} (${punctuality.replace('_', ' ')}).`,
      timestamp: now,
    };
  }

  return {
    ok: false,
    action: 'NO_ACTIVE_SHIFT',
    message:
      'No active shift assigned for your account right now; please contact your admin.',
    timestamp: now,
  };
};

export type ShiftLocationOverride = 'OFFICE' | 'REMOTE';

/**
 * Resolves whether offsite check-in is allowed for a shift.
 * A per-shift override takes precedence over the employee's default setting.
 */
export function resolveAllowOffsite(
  employeeDefaultAllowOffsite: boolean,
  shiftLocationOverride?: ShiftLocationOverride | null
): boolean {
  if (shiftLocationOverride === 'REMOTE') return true;
  if (shiftLocationOverride === 'OFFICE') return false;
  return employeeDefaultAllowOffsite;
}

export interface EmployeeCurrentStatus {
  state: 'CLOCKED_IN' | 'CLOCKED_OUT' | 'NOT_CLOCKED_IN' | 'NO_ACTIVE_SHIFT';
  shiftName?: string;
  clockInAt?: Date | null;
  clockOutAt?: Date | null;
  startAtUTC?: Date;
  endAtUTC?: Date;
  locationOverride?: ShiftLocationOverride | null;
}

/**
 * Returns the employee's current attendance status for Personal Check-In UI display.
 */
export const getEmployeeCurrentStatus = async (
  employeeId: number,
  now: Date = new Date()
): Promise<EmployeeCurrentStatus> => {
  const earlyWindowMs = getCheckinEarlyMinutes() * 60 * 1000;
  const lateWindowMs = getCheckoutLateMinutes() * 60 * 1000;

  // 1. Check for an active CLOCKED_IN session
  const openLogs = await db
    .select({
      log: attendanceLogsTable,
      shiftName: shiftsTable.name,
      locationOverride: employeeShiftsTable.locationOverride,
    })
    .from(attendanceLogsTable)
    .innerJoin(
      employeeShiftsTable,
      eq(attendanceLogsTable.employeeShiftId, employeeShiftsTable.id)
    )
    .innerJoin(shiftsTable, eq(employeeShiftsTable.shiftId, shiftsTable.id))
    .where(
      and(
        eq(attendanceLogsTable.employeeId, employeeId),
        eq(attendanceLogsTable.status, 'CLOCKED_IN')
      )
    )
    .orderBy(asc(attendanceLogsTable.scheduledStartUTC));

  for (const row of openLogs) {
    const checkoutDeadline = new Date(
      row.log.scheduledEndUTC.getTime() + lateWindowMs
    );
    if (now <= checkoutDeadline) {
      return {
        state: 'CLOCKED_IN',
        shiftName: row.shiftName,
        clockInAt: row.log.clockInAt,
        startAtUTC: row.log.scheduledStartUTC,
        endAtUTC: row.log.scheduledEndUTC,
        locationOverride: row.locationOverride,
      };
    }
  }

  // 2. Check shifts whose window covers `now`
  const latestStartBound = new Date(now.getTime() + earlyWindowMs);
  const candidateShifts = await db
    .select({
      assignment: employeeShiftsTable,
      shift: shiftsTable,
      existingLog: attendanceLogsTable,
    })
    .from(employeeShiftsTable)
    .innerJoin(shiftsTable, eq(employeeShiftsTable.shiftId, shiftsTable.id))
    .leftJoin(
      attendanceLogsTable,
      eq(attendanceLogsTable.employeeShiftId, employeeShiftsTable.id)
    )
    .where(
      and(
        eq(employeeShiftsTable.employeeId, employeeId),
        lte(employeeShiftsTable.startAtUTC, latestStartBound),
        gt(employeeShiftsTable.endAtUTC, now)
      )
    )
    .orderBy(asc(employeeShiftsTable.startAtUTC));

  for (const row of candidateShifts) {
    if (!row.existingLog) {
      return {
        state: 'NOT_CLOCKED_IN',
        shiftName: row.shift.name,
        startAtUTC: row.assignment.startAtUTC,
        endAtUTC: row.assignment.endAtUTC,
        locationOverride: row.assignment.locationOverride,
      };
    }
  }

  // 3. Check if employee completed a shift today
  const todayStr = formatBusinessDate(now);
  const todayLogs = await db
    .select({
      log: attendanceLogsTable,
      shiftName: shiftsTable.name,
      locationOverride: employeeShiftsTable.locationOverride,
    })
    .from(employeeShiftsTable)
    .innerJoin(shiftsTable, eq(employeeShiftsTable.shiftId, shiftsTable.id))
    .innerJoin(
      attendanceLogsTable,
      eq(attendanceLogsTable.employeeShiftId, employeeShiftsTable.id)
    )
    .where(
      and(
        eq(employeeShiftsTable.employeeId, employeeId),
        eq(employeeShiftsTable.shiftDate, todayStr),
        eq(attendanceLogsTable.status, 'CLOCKED_OUT')
      )
    )
    .orderBy(asc(employeeShiftsTable.startAtUTC));

  if (todayLogs.length > 0) {
    const latest = todayLogs[todayLogs.length - 1];
    return {
      state: 'CLOCKED_OUT',
      shiftName: latest.shiftName,
      clockInAt: latest.log.clockInAt,
      clockOutAt: latest.log.clockOutAt,
      locationOverride: latest.locationOverride,
    };
  }

  return { state: 'NO_ACTIVE_SHIFT' };
};

