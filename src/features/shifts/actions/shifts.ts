'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import { db } from '@/db';
import { employeeShiftsTable, employeeTable, shiftsTable } from '@/db/schema';
import { actionErr, actionOk, type ActionResult } from '@/lib/action-result';
import { getCurrentAdmin } from '@/lib/session';
import { computeShiftUtcBounds } from '@/lib/shifts';
import {
  fetchAssignedShifts,
  fetchShiftTemplates,
  type AssignedShiftsResponse,
  type AssignedShiftSortKey,
  type ShiftTemplatesResponse,
  type ShiftTemplateSortKey,
} from '@/features/shifts/services/shifts-directory';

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
});

const getAssignedShiftsSchema = z.object({
  page: z.number().int().min(1).default(1),
  pageSize: z.number().int().min(1).max(100).default(10),
  sortBy: z
    .enum([
      'shiftDate',
      'employeeName',
      'employeeCode',
      'shiftName',
      'startTime',
      'allowOvertime',
      'attendanceStatus',
    ])
    .default('shiftDate'),
  sortDir: z.enum(['asc', 'desc']).default('desc'),
  search: z.string().max(100).optional().default(''),
});

const getShiftTemplatesSchema = z.object({
  page: z.number().int().min(1).default(1),
  pageSize: z.number().int().min(1).max(100).default(10),
  sortBy: z
    .enum(['id', 'name', 'startTime', 'graceLateMinutes', 'archivedAt'])
    .default('id'),
  sortDir: z.enum(['asc', 'desc']).default('asc'),
  search: z.string().max(100).optional().default(''),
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

  const parsed = assignBulkSchema.safeParse({
    targetMode: formData.get('targetMode') ?? 'SELECTED',
    employeeIds: rawEmployeeIds.length > 0 ? rawEmployeeIds : undefined,
    shiftId: formData.get('shiftId'),
    startDate: formData.get('startDate'),
    endDate: typeof rawEndDate === 'string' && rawEndDate.trim() ? rawEndDate : undefined,
    allowOvertime: formData.get('allowOvertime') ?? undefined,
    maxOvertimeMinutes: formData.get('maxOvertimeMinutes') ?? 180,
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

  const dates: string[] = [];
  const MAX_DAYS = 62;
  while (cursor.getTime() <= endCursor.getTime()) {
    dates.push(cursor.toISOString().slice(0, 10));
    if (dates.length > MAX_DAYS) {
      return actionErr('BAD_REQUEST', `Date range cannot exceed ${MAX_DAYS} days at once.`);
    }
    cursor.setUTCDate(cursor.getUTCDate() + 1);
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

export async function getAssignedShifts(input: {
  page?: number;
  pageSize?: number;
  sortBy?: AssignedShiftSortKey;
  sortDir?: 'asc' | 'desc';
  search?: string;
}): Promise<ActionResult<AssignedShiftsResponse>> {
  const admin = await getCurrentAdmin();
  if (!admin) return actionErr('UNAUTHORIZED', 'You must be logged in as an admin.');

  const parsed = getAssignedShiftsSchema.safeParse(input);
  if (!parsed.success) {
    return actionErr('BAD_REQUEST', parsed.error.issues[0]?.message ?? 'Invalid query.');
  }

  return actionOk(await fetchAssignedShifts(parsed.data));
}

export async function getShiftTemplates(input: {
  page?: number;
  pageSize?: number;
  sortBy?: ShiftTemplateSortKey;
  sortDir?: 'asc' | 'desc';
  search?: string;
}): Promise<ActionResult<ShiftTemplatesResponse>> {
  const admin = await getCurrentAdmin();
  if (!admin) return actionErr('UNAUTHORIZED', 'You must be logged in as an admin.');

  const parsed = getShiftTemplatesSchema.safeParse(input);
  if (!parsed.success) {
    return actionErr('BAD_REQUEST', parsed.error.issues[0]?.message ?? 'Invalid query.');
  }

  return actionOk(await fetchShiftTemplates(parsed.data));
}
