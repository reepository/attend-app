import { ActionError, defineAction } from 'astro:actions';
import { z } from 'astro/zod';
import { eq } from 'drizzle-orm';
import { db } from '@/db';
import {
  auditLogsTable,
  employeeFaceEmbeddingTable,
  employeeTable,
} from '@/db/schema';
import { generateToken } from '@/lib/auth';
import { encryptEmbedding } from '@/lib/crypto';
import { fetchEmployeesDirectory } from '@/lib/employees';
import { getFaceModelVersion, normalizeVector } from '@/lib/face';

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

  /**
   * 5. Enroll 3-5 encrypted face embeddings for an employee (JSON payload)
   */
  enrollEmployeeFace: defineAction({
    accept: 'json',
    input: z.object({
      employeeId: z.number().int().positive(),
      consentAccepted: z.literal(true),
      samples: z
        .array(
          z.object({
            label: z.string().min(1).max(40),
            vector: z
              .array(z.number().finite())
              .min(64)
              .max(2048),
          })
        )
        .min(3, 'At least 3 face samples are required')
        .max(5, 'Maximum 5 face samples allowed'),
    }),
    handler: async (input, context) => {
      const admin = requireAdmin(context.locals);

      const [employee] = await db
        .select({ id: employeeTable.id, name: employeeTable.name })
        .from(employeeTable)
        .where(eq(employeeTable.id, input.employeeId))
        .limit(1);

      if (!employee) {
        throw new ActionError({
          code: 'NOT_FOUND',
          message: 'Employee not found.',
        });
      }

      const modelVersion = getFaceModelVersion();
      const encryptedRows = input.samples.map((sample) => {
        const normalized = normalizeVector(sample.vector);
        const encrypted = encryptEmbedding(normalized);
        return {
          employeeId: input.employeeId,
          embeddingCiphertext: encrypted.ciphertext,
          encryptionIv: encrypted.iv,
          encryptionTag: encrypted.tag,
          modelVersion,
          sampleLabel: sample.label,
        };
      });

      await db
        .delete(employeeFaceEmbeddingTable)
        .where(eq(employeeFaceEmbeddingTable.employeeId, input.employeeId));

      await db.insert(employeeFaceEmbeddingTable).values(encryptedRows);

      await db
        .update(employeeTable)
        .set({ biometricConsentAt: new Date() })
        .where(eq(employeeTable.id, input.employeeId));

      await db.insert(auditLogsTable).values({
        actorAdminId: admin.id,
        action: 'ENROLL_FACE',
        targetType: 'employee',
        targetId: String(input.employeeId),
        metadata: {
          sampleCount: encryptedRows.length,
          modelVersion,
        },
      });

      return {
        success: true,
        employeeName: employee.name,
        sampleCount: encryptedRows.length,
      };
    },
  }),

  /**
   * 6. Permanently wipe an employee's biometric face embeddings (UU PDP / GDPR erasure)
   */
  wipeEmployeeFace: defineAction({
    accept: 'form',
    input: z.object({
      employeeId: z.coerce.number().int().positive(),
    }),
    handler: async (input, context) => {
      const admin = requireAdmin(context.locals);

      await db
        .delete(employeeFaceEmbeddingTable)
        .where(eq(employeeFaceEmbeddingTable.employeeId, input.employeeId));

      await db
        .update(employeeTable)
        .set({ biometricConsentAt: null })
        .where(eq(employeeTable.id, input.employeeId));

      await db.insert(auditLogsTable).values({
        actorAdminId: admin.id,
        action: 'DELETE_FACE',
        targetType: 'employee',
        targetId: String(input.employeeId),
        metadata: { reason: 'admin-wipe' },
      });

      return { success: true };
    },
  }),

  /**
   * 7. Paginated, sortable, searchable query for Employee Directory
   */
  getEmployeesDirectory: defineAction({
    accept: 'json',
    input: z.object({
      page: z.number().int().min(1).default(1),
      pageSize: z.number().int().min(1).max(100).default(10),
      sortBy: z
        .enum(['id', 'name', 'employeeCode', 'allowOffsite', 'faceSampleCount', 'isActive'])
        .default('id'),
      sortDir: z.enum(['asc', 'desc']).default('asc'),
      search: z.string().max(100).optional().default(''),
    }),
    handler: async (input, context) => {
      requireAdmin(context.locals);
      return fetchEmployeesDirectory(input);
    },
  }),
};
