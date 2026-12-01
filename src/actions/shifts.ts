import { ActionError, defineAction } from 'astro:actions';
import { z } from 'astro/zod';
import { and, eq } from 'drizzle-orm';
import { db } from '@/db';
import { employeeShiftsTable, employeeTable, shiftsTable } from '@/db/schema';
import { computeShiftUtcBounds } from '@/lib/shifts';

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
        .optional()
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
        .optional()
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
};

