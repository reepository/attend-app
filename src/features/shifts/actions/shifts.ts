'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { and, eq, gte, inArray, isNull, lte } from 'drizzle-orm';
import { db } from '@/db';
import {
  attendanceLogsTable,
  companyHolidaysTable,
  employeeShiftsTable,
  employeeTable,
  shiftsTable,
} from '@/db/schema';
import { actionErr, actionOk, type ActionResult } from '@/lib/action-result';
import { getCurrentAdmin } from '@/lib/session';
import { computeShiftUtcBounds, formatBusinessDate } from '@/lib/shifts';

const normalizeTime = (t: string): string => (t.length === 5 ? `${t}:00` : t);

const createShiftTemplateSchema = z.object({
  name: z.string().trim().min(2, 'Shift name is required'),
  startTime: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/, 'Invalid start time (HH:MM)'),
  endTime: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/, 'Invalid end time (HH:MM)'),
  graceLateMinutes: z.coerce.number().int().min(0).max(120).default(5),
  crossesMidnight: z
    .enum(['true', 'false', 'on'])
    .nullish()
    .transform((val) => val === 'true' || val === 'on'),
});

const updateShiftTemplateSchema = createShiftTemplateSchema.extend({
  shiftId: z.coerce.number().int().positive('Invalid shift template ID'),
  updateUpcomingSchedules: z
    .enum(['true', 'false', 'on'])
    .nullish()
    .transform((val) => val === 'true' || val === 'on'),
});

const assignBulkSchema = z.object({
  targetMode: z.enum(['ALL', 'SELECTED']).default('SELECTED'),
  employeeIds: z.array(z.coerce.number().int().positive()).nullish(),
  shiftId: z.coerce.number().int().positive(),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Start date must be YYYY-MM-DD'),
  endDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'End date must be YYYY-MM-DD')
    .nullish(),
  allowOvertime: z
    .enum(['true', 'false', 'on'])
    .nullish()
    .transform((val) => val === 'true' || val === 'on'),
  maxOvertimeMinutes: z.coerce.number().int().min(0).max(720).default(180),
  locationOverride: z.enum(['DEFAULT', 'OFFICE', 'REMOTE']).default('DEFAULT'),
  daysOfWeek: z.array(z.coerce.number().int().min(0).max(6)).nullish(),
  skipHolidays: z
    .enum(['true', 'false', 'on'])
    .nullish()
    .transform((val) => val === 'true' || val === 'on'),
});

export async function createShiftTemplate(formData: FormData): Promise<
  ActionResult<{ success: true; shift: { id: number; name: string } }>
> {
  const admin = await getCurrentAdmin();
  if (!admin) return actionErr('UNAUTHORIZED', 'You must be logged in as an admin.');

  const parsed = createShiftTemplateSchema.safeParse({
    name: formData.get('name'),
    startTime: formData.get('startTime'),
    endTime: formData.get('endTime'),
    graceLateMinutes: formData.get('graceLateMinutes'),
    crossesMidnight: formData.get('crossesMidnight') ?? undefined,
  });

  if (!parsed.success) {
    return actionErr('BAD_REQUEST', parsed.error.issues[0]?.message ?? 'Invalid input.');
  }

  const startTime = normalizeTime(parsed.data.startTime);
  const endTime = normalizeTime(parsed.data.endTime);
  const crossesMidnight = parsed.data.crossesMidnight || endTime <= startTime;

  const [created] = await db
    .insert(shiftsTable)
    .values({
      name: parsed.data.name,
      startTime,
      endTime,
      graceLateMinutes: parsed.data.graceLateMinutes,
      crossesMidnight,
    })
    .returning({ id: shiftsTable.id, name: shiftsTable.name });

  revalidatePath('/admin/shifts/templates');
  return actionOk({ success: true, shift: created });
}

export async function updateShiftTemplate(formData: FormData): Promise<
  ActionResult<{
    success: true;
    shift: { id: number; name: string };
    updatedSchedulesCount: number;
  }>
> {
  const admin = await getCurrentAdmin();
  if (!admin) return actionErr('UNAUTHORIZED', 'You must be logged in as an admin.');

  const parsed = updateShiftTemplateSchema.safeParse({
    shiftId: formData.get('shiftId'),
    name: formData.get('name'),
    startTime: formData.get('startTime'),
    endTime: formData.get('endTime'),
    graceLateMinutes: formData.get('graceLateMinutes'),
    crossesMidnight: formData.get('crossesMidnight') ?? undefined,
    updateUpcomingSchedules: formData.get('updateUpcomingSchedules') ?? undefined,
  });

  if (!parsed.success) {
    return actionErr('BAD_REQUEST', parsed.error.issues[0]?.message ?? 'Invalid input.');
  }

  const startTime = normalizeTime(parsed.data.startTime);
  const endTime = normalizeTime(parsed.data.endTime);
  const crossesMidnight = parsed.data.crossesMidnight || endTime <= startTime;

  const [updated] = await db
    .update(shiftsTable)
    .set({
      name: parsed.data.name,
      startTime,
      endTime,
      graceLateMinutes: parsed.data.graceLateMinutes,
      crossesMidnight,
    })
    .where(eq(shiftsTable.id, parsed.data.shiftId))
    .returning({ id: shiftsTable.id, name: shiftsTable.name });

  if (!updated) return actionErr('NOT_FOUND', 'Shift template not found.');

  let updatedSchedulesCount = 0;

  if (parsed.data.updateUpcomingSchedules) {
    const todayStr = formatBusinessDate();
    const upcomingUnclocked = await db
      .select({
        id: employeeShiftsTable.id,
        shiftDate: employeeShiftsTable.shiftDate,
      })
      .from(employeeShiftsTable)
      .leftJoin(
        attendanceLogsTable,
        eq(attendanceLogsTable.employeeShiftId, employeeShiftsTable.id)
      )
      .where(
        and(
          eq(employeeShiftsTable.shiftId, updated.id),
          gte(employeeShiftsTable.shiftDate, todayStr),
          isNull(attendanceLogsTable.id)
        )
      );

    for (const row of upcomingUnclocked) {
      const { startAtUTC, endAtUTC } = computeShiftUtcBounds(
        row.shiftDate,
        startTime,
        endTime,
        crossesMidnight
      );
      await db
        .update(employeeShiftsTable)
        .set({ startAtUTC, endAtUTC })
        .where(eq(employeeShiftsTable.id, row.id));
      updatedSchedulesCount += 1;
    }
  }

  revalidatePath('/admin/shifts/templates');
  revalidatePath('/admin/shifts');
  revalidatePath('/admin');
  revalidatePath('/admin/logs');

  return actionOk({ success: true, shift: updated, updatedSchedulesCount });
}

export async function toggleArchiveShiftTemplate(
  shiftId: number,
  archive: boolean
): Promise<ActionResult<{ success: true }>> {
  const admin = await getCurrentAdmin();
  if (!admin) return actionErr('UNAUTHORIZED', 'You must be logged in as an admin.');

  const parsedId = z.number().int().positive().safeParse(shiftId);
  if (!parsedId.success) return actionErr('BAD_REQUEST', 'Invalid shift template ID.');

  const [updated] = await db
    .update(shiftsTable)
    .set({ archivedAt: archive ? new Date() : null })
    .where(eq(shiftsTable.id, parsedId.data))
    .returning({ id: shiftsTable.id });

  if (!updated) return actionErr('NOT_FOUND', 'Shift template not found.');

  revalidatePath('/admin/shifts/templates');
  return actionOk({ success: true });
}

export async function assignEmployeeShiftsBulk(formData: FormData): Promise<
  ActionResult<{
    success: true;
    shiftName: string;
    employeeCount: number;
    dayCount: number;
    createdCount: number;
    skippedCount: number;
  }>
> {
  const admin = await getCurrentAdmin();
  if (!admin) return actionErr('UNAUTHORIZED', 'You must be logged in as an admin.');

  const rawEndDate = formData.get('endDate');
  const rawEmployeeIds = formData.getAll('employeeIds').filter(Boolean);
  const rawDaysOfWeek = formData.getAll('daysOfWeek').filter(Boolean);

  const parsed = assignBulkSchema.safeParse({
    targetMode: formData.get('targetMode') ?? 'SELECTED',
    employeeIds: rawEmployeeIds.length > 0 ? rawEmployeeIds : undefined,
    shiftId: formData.get('shiftId'),
    startDate: formData.get('startDate'),
    endDate: typeof rawEndDate === 'string' && rawEndDate.trim() ? rawEndDate : undefined,
    allowOvertime: formData.get('allowOvertime') ?? undefined,
    maxOvertimeMinutes: formData.get('maxOvertimeMinutes') ?? 180,
    locationOverride: formData.get('locationOverride') ?? 'DEFAULT',
    daysOfWeek: rawDaysOfWeek.length > 0 ? rawDaysOfWeek : undefined,
    skipHolidays: formData.get('skipHolidays') ?? undefined,
  });

  if (!parsed.success) {
    return actionErr('BAD_REQUEST', parsed.error.issues[0]?.message ?? 'Invalid input.');
  }

  const input = parsed.data;
  const effectiveEndDate = input.endDate || input.startDate;
  if (effectiveEndDate < input.startDate) {
    return actionErr('BAD_REQUEST', 'End date cannot be earlier than start date.');
  }

  const [sy, sm, sd] = input.startDate.split('-').map(Number);
  const [ey, em, ed] = effectiveEndDate.split('-').map(Number);
  const cursor = new Date(Date.UTC(sy, sm - 1, sd));
  const endCursor = new Date(Date.UTC(ey, em - 1, ed));

  const allowedDays =
    input.daysOfWeek && input.daysOfWeek.length > 0 ? new Set(input.daysOfWeek) : null;

  let holidaySet = new Set<string>();
  if (input.skipHolidays) {
    const holidays = await db
      .select({ date: companyHolidaysTable.date })
      .from(companyHolidaysTable)
      .where(
        and(
          gte(companyHolidaysTable.date, input.startDate),
          lte(companyHolidaysTable.date, effectiveEndDate)
        )
      );
    holidaySet = new Set(holidays.map((h) => h.date));
  }

  const dates: string[] = [];
  const MAX_SPAN_DAYS = 93;
  let scannedDays = 0;
  while (cursor.getTime() <= endCursor.getTime()) {
    scannedDays += 1;
    if (scannedDays > MAX_SPAN_DAYS) {
      return actionErr('BAD_REQUEST', `Date range cannot exceed ${MAX_SPAN_DAYS} days at once.`);
    }
    const iso = cursor.toISOString().slice(0, 10);
    if ((!allowedDays || allowedDays.has(cursor.getUTCDay())) && !holidaySet.has(iso)) {
      dates.push(iso);
    }
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }

  if (dates.length === 0) {
    return actionErr(
      'BAD_REQUEST',
      'No dates in the selected range match the chosen weekdays (or all matching dates are company holidays).'
    );
  }

  const [shift] = await db
    .select()
    .from(shiftsTable)
    .where(eq(shiftsTable.id, input.shiftId))
    .limit(1);

  if (!shift || shift.archivedAt) {
    return actionErr('BAD_REQUEST', 'Selected shift template is not found or archived.');
  }

  let targetEmployees: { id: number; name: string }[] = [];
  if (input.targetMode === 'ALL') {
    targetEmployees = await db
      .select({ id: employeeTable.id, name: employeeTable.name })
      .from(employeeTable)
      .where(and(eq(employeeTable.isActive, true), isNull(employeeTable.archivedAt)));
  } else {
    const selectedIds = Array.from(new Set(input.employeeIds ?? []));
    if (selectedIds.length === 0) {
      return actionErr(
        'BAD_REQUEST',
        'Please select at least one employee, or choose All Active Employees.'
      );
    }

    targetEmployees = await db
      .select({ id: employeeTable.id, name: employeeTable.name })
      .from(employeeTable)
      .where(
        and(
          inArray(employeeTable.id, selectedIds),
          eq(employeeTable.isActive, true),
          isNull(employeeTable.archivedAt)
        )
      );
  }

  if (targetEmployees.length === 0) {
    return actionErr('BAD_REQUEST', 'No active employees found for this assignment.');
  }

  const rowsToInsert = dates.flatMap((shiftDate) => {
    const { startAtUTC, endAtUTC } = computeShiftUtcBounds(
      shiftDate,
      shift.startTime,
      shift.endTime,
      shift.crossesMidnight
    );

    return targetEmployees.map((emp) => ({
      employeeId: emp.id,
      shiftId: shift.id,
      shiftDate,
      startAtUTC,
      endAtUTC,
      allowOvertime: input.allowOvertime,
      maxOvertimeMinutes: input.maxOvertimeMinutes,
      locationOverride: input.locationOverride === 'DEFAULT' ? null : input.locationOverride,
    }));
  });

  const inserted = await db
    .insert(employeeShiftsTable)
    .values(rowsToInsert)
    .onConflictDoNothing({
      target: [
        employeeShiftsTable.employeeId,
        employeeShiftsTable.shiftId,
        employeeShiftsTable.shiftDate,
      ],
    })
    .returning({ id: employeeShiftsTable.id });

  revalidatePath('/admin/shifts');
  revalidatePath('/admin');
  return actionOk({
    success: true,
    shiftName: shift.name,
    employeeCount: targetEmployees.length,
    dayCount: dates.length,
    createdCount: inserted.length,
    skippedCount: rowsToInsert.length - inserted.length,
  });
}

export async function copyPreviousWeekShifts(targetWeekStart: string): Promise<
  ActionResult<{
    success: true;
    copiedCount: number;
    skippedCount: number;
    sourceCount: number;
  }>
> {
  const admin = await getCurrentAdmin();
  if (!admin) return actionErr('UNAUTHORIZED', 'You must be logged in as an admin.');

  const parsedDate = z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Target week start must be YYYY-MM-DD')
    .safeParse(targetWeekStart);
  if (!parsedDate.success) {
    return actionErr('BAD_REQUEST', parsedDate.error.issues[0]?.message ?? 'Invalid date.');
  }

  const addDaysIso = (iso: string, delta: number): string => {
    const [y, m, d] = iso.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d + delta));
    return dt.toISOString().slice(0, 10);
  };

  const sourceWeekStart = addDaysIso(parsedDate.data, -7);
  const sourceWeekEnd = addDaysIso(parsedDate.data, -1);

  const sourceShifts = await db
    .select({
      employeeId: employeeShiftsTable.employeeId,
      shiftId: employeeShiftsTable.shiftId,
      shiftDate: employeeShiftsTable.shiftDate,
      allowOvertime: employeeShiftsTable.allowOvertime,
      maxOvertimeMinutes: employeeShiftsTable.maxOvertimeMinutes,
      locationOverride: employeeShiftsTable.locationOverride,
      startTime: shiftsTable.startTime,
      endTime: shiftsTable.endTime,
      crossesMidnight: shiftsTable.crossesMidnight,
    })
    .from(employeeShiftsTable)
    .innerJoin(employeeTable, eq(employeeShiftsTable.employeeId, employeeTable.id))
    .innerJoin(shiftsTable, eq(employeeShiftsTable.shiftId, shiftsTable.id))
    .where(
      and(
        gte(employeeShiftsTable.shiftDate, sourceWeekStart),
        lte(employeeShiftsTable.shiftDate, sourceWeekEnd),
        eq(employeeTable.isActive, true),
        isNull(employeeTable.archivedAt),
        isNull(shiftsTable.archivedAt)
      )
    );

  if (sourceShifts.length === 0) {
    return actionErr(
      'BAD_REQUEST',
      'No active shifts found in the previous week to copy.'
    );
  }

  const rowsToInsert = sourceShifts.map((s) => {
    const newShiftDate = addDaysIso(s.shiftDate, 7);
    const { startAtUTC, endAtUTC } = computeShiftUtcBounds(
      newShiftDate,
      s.startTime,
      s.endTime,
      s.crossesMidnight
    );
    return {
      employeeId: s.employeeId,
      shiftId: s.shiftId,
      shiftDate: newShiftDate,
      startAtUTC,
      endAtUTC,
      allowOvertime: s.allowOvertime,
      maxOvertimeMinutes: s.maxOvertimeMinutes,
      locationOverride: s.locationOverride,
    };
  });

  const inserted = await db
    .insert(employeeShiftsTable)
    .values(rowsToInsert)
    .onConflictDoNothing({
      target: [
        employeeShiftsTable.employeeId,
        employeeShiftsTable.shiftId,
        employeeShiftsTable.shiftDate,
      ],
    })
    .returning({ id: employeeShiftsTable.id });

  revalidatePath('/admin/shifts');
  revalidatePath('/admin');

  return actionOk({
    success: true,
    copiedCount: inserted.length,
    skippedCount: rowsToInsert.length - inserted.length,
    sourceCount: sourceShifts.length,
  });
}

export async function updateEmployeeShiftLocation(
  employeeShiftId: number,
  locationOverride: 'OFFICE' | 'REMOTE' | null
): Promise<ActionResult<{ success: true }>> {
  const admin = await getCurrentAdmin();
  if (!admin) return actionErr('UNAUTHORIZED', 'You must be logged in as an admin.');

  const parsedId = z.number().int().positive().safeParse(employeeShiftId);
  if (!parsedId.success) return actionErr('BAD_REQUEST', 'Invalid shift ID.');

  const parsedOverride = z.enum(['OFFICE', 'REMOTE']).nullable().safeParse(locationOverride);
  if (!parsedOverride.success) return actionErr('BAD_REQUEST', 'Invalid location policy.');

  const [updated] = await db
    .update(employeeShiftsTable)
    .set({ locationOverride: parsedOverride.data })
    .where(eq(employeeShiftsTable.id, parsedId.data))
    .returning({ id: employeeShiftsTable.id });

  if (!updated) return actionErr('NOT_FOUND', 'Scheduled shift not found.');

  revalidatePath('/admin/shifts');
  revalidatePath('/admin');
  return actionOk({ success: true });
}

export async function deleteEmployeeShift(
  employeeShiftId: number
): Promise<ActionResult<{ success: true }>> {
  const admin = await getCurrentAdmin();
  if (!admin) return actionErr('UNAUTHORIZED', 'You must be logged in as an admin.');

  const parsedId = z.number().int().positive().safeParse(employeeShiftId);
  if (!parsedId.success) return actionErr('BAD_REQUEST', 'Invalid shift ID.');

  await db
    .delete(employeeShiftsTable)
    .where(eq(employeeShiftsTable.id, parsedId.data));

  revalidatePath('/admin/shifts');
  revalidatePath('/admin');
  return actionOk({ success: true });
}
