'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { and, eq, gte, lte } from 'drizzle-orm';
import { db } from '@/db';
import {
  attendanceLogsTable,
  auditLogsTable,
  employeeRequestsTable,
  employeeShiftsTable,
  employeeTable,
} from '@/db/schema';
import { actionErr, actionOk, type ActionResult } from '@/lib/action-result';
import { getCurrentAdmin } from '@/lib/session';

const submitRequestSchema = z.object({
  token: z.string().min(1, 'Invalid personal check-in link.'),
  type: z.enum(['WFH', 'LEAVE', 'SICK']),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Start date must be YYYY-MM-DD'),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'End date must be YYYY-MM-DD'),
  reason: z.string().trim().min(3, 'Please enter a short reason (at least 3 characters)').max(500),
});

export async function submitEmployeeRequest(formData: FormData): Promise<
  ActionResult<{ success: true; requestId: number }>
> {
  const parsed = submitRequestSchema.safeParse({
    token: formData.get('token'),
    type: formData.get('type'),
    startDate: formData.get('startDate'),
    endDate: formData.get('endDate') || formData.get('startDate'),
    reason: formData.get('reason'),
  });

  if (!parsed.success) {
    return actionErr('BAD_REQUEST', parsed.error.issues[0]?.message ?? 'Invalid request.');
  }

  const input = parsed.data;
  if (input.endDate < input.startDate) {
    return actionErr('BAD_REQUEST', 'End date cannot be earlier than start date.');
  }

  const [employee] = await db
    .select({ id: employeeTable.id, isActive: employeeTable.isActive })
    .from(employeeTable)
    .where(eq(employeeTable.personalToken, input.token))
    .limit(1);

  if (!employee || !employee.isActive) {
    return actionErr('UNAUTHORIZED', 'Invalid or deactivated personal check-in link.');
  }

  const [created] = await db
    .insert(employeeRequestsTable)
    .values({
      employeeId: employee.id,
      type: input.type,
      startDate: input.startDate,
      endDate: input.endDate,
      reason: input.reason,
      status: 'PENDING',
    })
    .returning({ id: employeeRequestsTable.id });

  revalidatePath('/admin/requests');
  return actionOk({ success: true, requestId: created.id });
}

export async function cancelEmployeeRequest(
  token: string,
  requestId: number
): Promise<ActionResult<{ success: true }>> {
  const parsedId = z.number().int().positive().safeParse(requestId);
  if (!token || !parsedId.success) {
    return actionErr('BAD_REQUEST', 'Invalid request.');
  }

  const [employee] = await db
    .select({ id: employeeTable.id, isActive: employeeTable.isActive })
    .from(employeeTable)
    .where(eq(employeeTable.personalToken, token))
    .limit(1);

  if (!employee || !employee.isActive) {
    return actionErr('UNAUTHORIZED', 'Invalid or deactivated personal check-in link.');
  }

  const [deleted] = await db
    .delete(employeeRequestsTable)
    .where(
      and(
        eq(employeeRequestsTable.id, parsedId.data),
        eq(employeeRequestsTable.employeeId, employee.id),
        eq(employeeRequestsTable.status, 'PENDING')
      )
    )
    .returning({ id: employeeRequestsTable.id });

  if (!deleted) {
    return actionErr('NOT_FOUND', 'Pending request not found or already reviewed.');
  }

  revalidatePath('/admin/requests');
  return actionOk({ success: true });
}

const reviewRequestSchema = z.object({
  requestId: z.coerce.number().int().positive(),
  decision: z.enum(['APPROVED', 'REJECTED']),
  reviewNote: z
    .string()
    .trim()
    .max(300)
    .nullish()
    .transform((v) => v || null),
});

export async function reviewEmployeeRequest(input: {
  requestId: number;
  decision: 'APPROVED' | 'REJECTED';
  reviewNote?: string;
}): Promise<ActionResult<{ success: true; affectedShiftsCount: number }>> {
  const admin = await getCurrentAdmin();
  if (!admin) return actionErr('UNAUTHORIZED', 'Admin session required.');

  const parsed = reviewRequestSchema.safeParse(input);
  if (!parsed.success) {
    return actionErr('BAD_REQUEST', parsed.error.issues[0]?.message ?? 'Invalid review.');
  }

  const [reqRow] = await db
    .select()
    .from(employeeRequestsTable)
    .where(eq(employeeRequestsTable.id, parsed.data.requestId))
    .limit(1);

  if (!reqRow) return actionErr('NOT_FOUND', 'Request not found.');
  if (reqRow.status !== 'PENDING') {
    return actionErr('BAD_REQUEST', 'This request has already been reviewed.');
  }

  const now = new Date();
  await db
    .update(employeeRequestsTable)
    .set({
      status: parsed.data.decision,
      reviewedByAdminId: admin.id,
      reviewNote: parsed.data.reviewNote,
      reviewedAt: now,
    })
    .where(eq(employeeRequestsTable.id, reqRow.id));

  let affectedShiftsCount = 0;

  if (parsed.data.decision === 'APPROVED') {
    const matchingShifts = await db
      .select()
      .from(employeeShiftsTable)
      .where(
        and(
          eq(employeeShiftsTable.employeeId, reqRow.employeeId),
          gte(employeeShiftsTable.shiftDate, reqRow.startDate),
          lte(employeeShiftsTable.shiftDate, reqRow.endDate)
        )
      );

    affectedShiftsCount = matchingShifts.length;

    if (reqRow.type === 'WFH') {
      if (matchingShifts.length > 0) {
        await db
          .update(employeeShiftsTable)
          .set({ locationOverride: 'REMOTE' })
          .where(
            and(
              eq(employeeShiftsTable.employeeId, reqRow.employeeId),
              gte(employeeShiftsTable.shiftDate, reqRow.startDate),
              lte(employeeShiftsTable.shiftDate, reqRow.endDate)
            )
          );
      }
    } else {
      // LEAVE or SICK: mark matching shifts as EXCUSED in attendanceLogs
      const noteText = `Approved ${reqRow.type === 'SICK' ? 'Sick' : 'Leave'} request: ${reqRow.reason}`;
      for (const shift of matchingShifts) {
        const [existingLog] = await db
          .select({ id: attendanceLogsTable.id })
          .from(attendanceLogsTable)
          .where(eq(attendanceLogsTable.employeeShiftId, shift.id))
          .limit(1);

        if (existingLog) {
          await db
            .update(attendanceLogsTable)
            .set({
              status: 'EXCUSED',
              punctuality: 'ON_TIME',
              lateMinutes: 0,
              punchSource: 'ADMIN_MANUAL',
              adminNote: noteText,
              updatedAt: now,
            })
            .where(eq(attendanceLogsTable.id, existingLog.id));
        } else {
          await db.insert(attendanceLogsTable).values({
            employeeId: shift.employeeId,
            employeeShiftId: shift.id,
            scheduledStartUTC: shift.startAtUTC,
            scheduledEndUTC: shift.endAtUTC,
            status: 'EXCUSED',
            punctuality: 'ON_TIME',
            lateMinutes: 0,
            overtimeStatus: 'NONE',
            punchSource: 'ADMIN_MANUAL',
            adminNote: noteText,
          });
        }
      }
    }
  }

  await db.insert(auditLogsTable).values({
    actorAdminId: admin.id,
    action: 'OVERRIDE_ATTENDANCE',
    targetType: 'employee_request',
    targetId: String(reqRow.id),
    metadata: {
      type: 'EMPLOYEE_REQUEST_REVIEW',
      requestType: reqRow.type,
      decision: parsed.data.decision,
      startDate: reqRow.startDate,
      endDate: reqRow.endDate,
      affectedShiftsCount,
    },
  });

  revalidatePath('/admin/requests');
  revalidatePath('/admin/shifts');
  revalidatePath('/admin/logs');
  revalidatePath('/admin');

  return actionOk({ success: true, affectedShiftsCount });
}

