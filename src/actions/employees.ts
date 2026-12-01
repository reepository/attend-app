import { ActionError, defineAction } from 'astro:actions';
import { z } from 'astro/zod';
import { eq } from 'drizzle-orm';
import { db } from '@/db';
import { employeeTable } from '@/db/schema';
import { generateToken } from '@/lib/auth';

const requireAdmin = (locals: App.Locals) => {
  if (!locals.admin) {
    throw new ActionError({
      code: 'UNAUTHORIZED',
      message: 'You must be logged in as an admin.',
    });
  }
  return locals.admin;
};

export const employeeActions = {
  /**
   * 1. Create a new employee with a unique personal check-in token
   */
  createEmployee: defineAction({
    accept: 'form',
    input: z.object({
      employeeCode: z
        .string()
        .trim()
        .min(2, 'Employee code is required (e.g. EMP-001)')
        .transform((val) => val.toUpperCase()),
      name: z.string().trim().min(2, 'Full name must be at least 2 characters'),
      allowOffsite: z
        .enum(['true', 'false', 'on'])
        .optional()
        .transform((val) => val === 'true' || val === 'on'),
    }),
    handler: async (input, context) => {
      requireAdmin(context.locals);

      const [existing] = await db
        .select({ id: employeeTable.id })
        .from(employeeTable)
        .where(eq(employeeTable.employeeCode, input.employeeCode))
        .limit(1);

      if (existing) {
        throw new ActionError({
          code: 'CONFLICT',
          message: `Employee code "${input.employeeCode}" is already in use.`,
        });
      }

      const personalToken = generateToken(24);

      const [created] = await db
        .insert(employeeTable)
        .values({
          employeeCode: input.employeeCode,
          name: input.name,
          personalToken,
          allowOffsite: input.allowOffsite,
          isActive: true,
        })
        .returning();

      return { success: true, employee: created };
    },
  }),

  /**
   * 2. Update employee details (name, employeeCode, allowOffsite)
   */
  updateEmployee: defineAction({
    accept: 'form',
    input: z.object({
      employeeId: z.coerce.number().int().positive(),
      employeeCode: z
        .string()
        .trim()
        .min(2, 'Employee code is required')
        .transform((val) => val.toUpperCase()),
      name: z.string().trim().min(2, 'Full name must be at least 2 characters'),
      allowOffsite: z
        .enum(['true', 'false', 'on'])
        .optional()
        .transform((val) => val === 'true' || val === 'on'),
    }),
    handler: async (input, context) => {
      requireAdmin(context.locals);

      const [updated] = await db
        .update(employeeTable)
        .set({
          employeeCode: input.employeeCode,
          name: input.name,
          allowOffsite: input.allowOffsite,
        })
        .where(eq(employeeTable.id, input.employeeId))
        .returning();

      if (!updated) {
        throw new ActionError({
          code: 'NOT_FOUND',
          message: 'Employee not found.',
        });
      }

      return { success: true, employee: updated };
    },
  }),

  /**
   * 3. Rotate an employee's personal check-in link token
   */
  rotateEmployeeToken: defineAction({
    accept: 'form',
    input: z.object({
      employeeId: z.coerce.number().int().positive(),
    }),
    handler: async (input, context) => {
      requireAdmin(context.locals);

      const newPersonalToken = generateToken(24);

      const [updated] = await db
        .update(employeeTable)
        .set({
          personalToken: newPersonalToken,
        })
        .where(eq(employeeTable.id, input.employeeId))
        .returning({
          id: employeeTable.id,
          name: employeeTable.name,
          personalToken: employeeTable.personalToken,
        });

      if (!updated) {
        throw new ActionError({
          code: 'NOT_FOUND',
          message: 'Employee not found.',
        });
      }

      return { success: true, employee: updated };
    },
  }),

  /**
   * 4. Soft-archive or restore an employee
   */
  toggleArchiveEmployee: defineAction({
    accept: 'form',
    input: z.object({
      employeeId: z.coerce.number().int().positive(),
      archive: z.enum(['true', 'false']).transform((val) => val === 'true'),
    }),
    handler: async (input, context) => {
      requireAdmin(context.locals);

      const [updated] = await db
        .update(employeeTable)
        .set({
          isActive: !input.archive,
          archivedAt: input.archive ? new Date() : null,
        })
        .where(eq(employeeTable.id, input.employeeId))
        .returning();

      if (!updated) {
        throw new ActionError({
          code: 'NOT_FOUND',
          message: 'Employee not found.',
        });
      }

      return { success: true, employee: updated };
    },
  }),
};
