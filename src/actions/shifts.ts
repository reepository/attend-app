import { ActionError, defineAction } from 'astro:actions';
import { z } from 'astro/zod';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import { db } from '@/db';
import { employeeShiftsTable, employeeTable, shiftsTable } from '@/db/schema';
import { computeShiftUtcBounds } from '@/lib/shifts';
import { fetchAssignedShifts, fetchShiftTemplates } from '@/lib/shifts-directory';

const requireAdmin = (locals: App.Locals) => {
  if (!locals.admin) {
    throw new ActionError({
      code: 'UNAUTHORIZED',
      message: 'You must be logged in as an admin.',
    });
  }
  return locals.admin;
};

const normalizeTime = (t: string): string => {
  return t.length === 5 ? `${t}:00` : t;
};

export const shiftActions = {
  /**
   * 1. Create a reusable Shift Template (e.g. Morning Shift 08:00-17:00)
   */
  createShiftTemplate: defineAction({
    accept: 'form',
    input: z.object({
      name: z.string().trim().min(2, 'Shift name is required'),
      startTime: z
        .string()
        .regex(/^\d{2}:\d{2}(:\d{2})?$/, 'Invalid start time (HH:MM)'),
      endTime: z
        .string()
        .regex(/^\d{2}:\d{2}(:\d{2})?$/, 'Invalid end time (HH:MM)'),
      graceLateMinutes: z.coerce.number().int().min(0).max(120).default(5),
      crossesMidnight: z
        .enum(['true', 'false', 'on'])
        .nullish()
        .transform((val) => val === 'true' || val === 'on'),
    }),
    handler: async (input, context) => {
      requireAdmin(context.locals);

      const startTime = normalizeTime(input.startTime);
      const endTime = normalizeTime(input.endTime);
      const crossesMidnight = input.crossesMidnight || endTime <= startTime;

      const [created] = await db
        .insert(shiftsTable)
        .values({
          name: input.name,
          startTime,
          endTime,
          graceLateMinutes: input.graceLateMinutes,
          crossesMidnight,
        })
        .returning();

      return { success: true, shift: created };
    },
  }),

  /**
   * 2. Archive or restore a Shift Template
   */
  toggleArchiveShiftTemplate: defineAction({
    accept: 'form',
    input: z.object({
      shiftId: z.coerce.number().int().positive(),
      archive: z.enum(['true', 'false']).transform((val) => val === 'true'),
    }),
    handler: async (input, context) => {
      requireAdmin(context.locals);

      const [updated] = await db
        .update(shiftsTable)
        .set({
          archivedAt: input.archive ? new Date() : null,
        })
        .where(eq(shiftsTable.id, input.shiftId))
        .returning();

      if (!updated) {
        throw new ActionError({
          code: 'NOT_FOUND',
          message: 'Shift template not found.',
        });
      }

      return { success: true, shift: updated };
    },
  }),

  /**
   * 3. Assign a Shift Template to an Employee on a specific YYYY-MM-DD date
   */
  assignEmployeeShift: defineAction({
    accept: 'form',
    input: z.object({
      employeeId: z.coerce.number().int().positive(),
      shiftId: z.coerce.number().int().positive(),
      shiftDate: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be YYYY-MM-DD'),
      allowOvertime: z
        .enum(['true', 'false', 'on'])
        .nullish()
        .transform((val) => val === 'true' || val === 'on'),
      maxOvertimeMinutes: z.coerce.number().int().min(0).max(720).default(180),
    }),
    handler: async (input, context) => {
      requireAdmin(context.locals);

      const [employee] = await db
        .select()
        .from(employeeTable)
        .where(eq(employeeTable.id, input.employeeId))
        .limit(1);

      if (!employee || !employee.isActive) {
        throw new ActionError({
          code: 'BAD_REQUEST',
          message: 'Selected employee is not found or inactive.',
        });
      }

      const [shift] = await db
        .select()
        .from(shiftsTable)
        .where(eq(shiftsTable.id, input.shiftId))
        .limit(1);

      if (!shift || shift.archivedAt) {
        throw new ActionError({
          code: 'BAD_REQUEST',
          message: 'Selected shift template is not found or archived.',
        });
      }

      const [duplicate] = await db
        .select({ id: employeeShiftsTable.id })
        .from(employeeShiftsTable)
        .where(
          and(
            eq(employeeShiftsTable.employeeId, input.employeeId),
            eq(employeeShiftsTable.shiftId, input.shiftId),
            eq(employeeShiftsTable.shiftDate, input.shiftDate)
          )
        )
        .limit(1);

      if (duplicate) {
        throw new ActionError({
          code: 'CONFLICT',
          message: `${employee.name} is already assigned to ${shift.name} on ${input.shiftDate}.`,
        });
      }

      const { startAtUTC, endAtUTC } = computeShiftUtcBounds(
        input.shiftDate,
        shift.startTime,
        shift.endTime,
        shift.crossesMidnight
      );

      const [assigned] = await db
        .insert(employeeShiftsTable)
        .values({
          employeeId: input.employeeId,
          shiftId: input.shiftId,
          shiftDate: input.shiftDate,
          startAtUTC,
          endAtUTC,
          allowOvertime: input.allowOvertime,
          maxOvertimeMinutes: input.maxOvertimeMinutes,
        })
        .returning();

      return {
        success: true,
        assignment: assigned,
        employeeName: employee.name,
        shiftName: shift.name,
      };
    },
  }),

  /**
   * 3b. Bulk-assign a Shift Template for a single date or date range to all or selected employees
   */
  assignEmployeeShiftsBulk: defineAction({
    accept: 'form',
    input: z.object({
      targetMode: z.enum(['ALL', 'SELECTED']).default('SELECTED'),
      employeeIds: z.array(z.coerce.number().int().positive()).nullish(),
      shiftId: z.coerce.number().int().positive(),
      startDate: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/, 'Start date must be YYYY-MM-DD'),
      endDate: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/, 'End date must be YYYY-MM-DD')
        .nullish(),
      allowOvertime: z
        .enum(['true', 'false', 'on'])
        .nullish()
        .transform((val) => val === 'true' || val === 'on'),
      maxOvertimeMinutes: z.coerce.number().int().min(0).max(720).default(180),
    }),
    handler: async (input, context) => {
      requireAdmin(context.locals);

      const effectiveEndDate = input.endDate || input.startDate;
      if (effectiveEndDate < input.startDate) {
        throw new ActionError({
          code: 'BAD_REQUEST',
          message: 'End date cannot be earlier than start date.',
        });
      }

      // Build inclusive list of YYYY-MM-DD dates using UTC calendar arithmetic
      const [sy, sm, sd] = input.startDate.split('-').map(Number);
      const [ey, em, ed] = effectiveEndDate.split('-').map(Number);
      const cursor = new Date(Date.UTC(sy, sm - 1, sd));
      const endCursor = new Date(Date.UTC(ey, em - 1, ed));

      const dates: string[] = [];
      const MAX_DAYS = 62;
      while (cursor.getTime() <= endCursor.getTime()) {
        dates.push(cursor.toISOString().slice(0, 10));
        if (dates.length > MAX_DAYS) {
          throw new ActionError({
            code: 'BAD_REQUEST',
            message: `Date range cannot exceed ${MAX_DAYS} days at once.`,
          });
        }
        cursor.setUTCDate(cursor.getUTCDate() + 1);
      }

      const [shift] = await db
        .select()
        .from(shiftsTable)
        .where(eq(shiftsTable.id, input.shiftId))
        .limit(1);

      if (!shift || shift.archivedAt) {
        throw new ActionError({
          code: 'BAD_REQUEST',
          message: 'Selected shift template is not found or archived.',
        });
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
          throw new ActionError({
            code: 'BAD_REQUEST',
            message: 'Please select at least one employee, or choose All Active Employees.',
          });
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
        throw new ActionError({
          code: 'BAD_REQUEST',
          message: 'No active employees found for this assignment.',
        });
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

      return {
        success: true,
        shiftName: shift.name,
        employeeCount: targetEmployees.length,
        dayCount: dates.length,
        createdCount: inserted.length,
        skippedCount: rowsToInsert.length - inserted.length,
      };
    },
  }),

  /**
   * 4. Delete an assigned shift instance
   */
  deleteEmployeeShift: defineAction({
    accept: 'form',
    input: z.object({
      employeeShiftId: z.coerce.number().int().positive(),
    }),
    handler: async (input, context) => {
      requireAdmin(context.locals);

      await db
        .delete(employeeShiftsTable)
        .where(eq(employeeShiftsTable.id, input.employeeShiftId));

      return { success: true };
    },
  }),

  /**
   * 5. Paginated, sortable, searchable query for Assigned Shifts
   */
  getAssignedShifts: defineAction({
    accept: 'json',
    input: z.object({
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
    }),
    handler: async (input, context) => {
      requireAdmin(context.locals);
      return fetchAssignedShifts(input);
    },
  }),

  /**
   * 6. Paginated, sortable, searchable query for Shift Templates
   */
  getShiftTemplates: defineAction({
    accept: 'json',
    input: z.object({
      page: z.number().int().min(1).default(1),
      pageSize: z.number().int().min(1).max(100).default(10),
      sortBy: z
        .enum(['id', 'name', 'startTime', 'graceLateMinutes', 'archivedAt'])
        .default('id'),
      sortDir: z.enum(['asc', 'desc']).default('asc'),
      search: z.string().max(100).optional().default(''),
    }),
    handler: async (input, context) => {
      requireAdmin(context.locals);
      return fetchShiftTemplates(input);
    },
  }),
};

