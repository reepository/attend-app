'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { eq } from 'drizzle-orm';
import { db } from '@/db';
import {
  auditLogsTable,
  employeeFaceEmbeddingTable,
  employeeTable,
} from '@/db/schema';
import { actionErr, actionOk, type ActionResult } from '@/lib/action-result';
import { generateToken } from '@/lib/auth';
import { encryptEmbedding } from '@/lib/crypto';
import {
  fetchEmployeesDirectory,
  type EmployeesDirectoryResponse,
  type EmployeeSortKey,
} from '@/features/employees/services/employees';
import { getFaceModelVersion, normalizeVector } from '@/lib/face';
import { getCurrentAdmin } from '@/lib/session';

const createEmployeeSchema = z.object({
  employeeCode: z
    .string()
    .trim()
    .min(2, 'Employee code is required (e.g. EMP-001)')
    .transform((val) => val.toUpperCase()),
  name: z.string().trim().min(2, 'Full name must be at least 2 characters'),
  allowOffsite: z
    .enum(['true', 'false', 'on'])
    .nullish()
    .transform((val) => val === 'true' || val === 'on'),
});

const updateEmployeeSchema = z.object({
  employeeId: z.coerce.number().int().positive(),
  employeeCode: z
    .string()
    .trim()
    .min(2, 'Employee code is required')
    .transform((val) => val.toUpperCase()),
  name: z.string().trim().min(2, 'Full name must be at least 2 characters'),
  allowOffsite: z
    .enum(['true', 'false', 'on'])
    .nullish()
    .transform((val) => val === 'true' || val === 'on'),
});

const enrollFaceSchema = z.object({
  employeeId: z.number().int().positive(),
  consentAccepted: z.literal(true),
  samples: z
    .array(
      z.object({
        label: z.string().min(1).max(40),
        vector: z.array(z.number().finite()).min(64).max(2048),
      })
    )
    .min(3, 'At least 3 face samples are required')
    .max(5, 'Maximum 5 face samples allowed'),
});

const getDirectorySchema = z.object({
  page: z.number().int().min(1).default(1),
  pageSize: z.number().int().min(1).max(100).default(10),
  sortBy: z
    .enum(['id', 'name', 'employeeCode', 'allowOffsite', 'faceSampleCount', 'isActive'])
    .default('id'),
  sortDir: z.enum(['asc', 'desc']).default('asc'),
  search: z.string().max(100).optional().default(''),
});

export async function createEmployee(formData: FormData): Promise<
  ActionResult<{
    success: true;
    employee: { id: number; name: string; employeeCode: string };
  }>
> {
  const admin = await getCurrentAdmin();
  if (!admin) return actionErr('UNAUTHORIZED', 'You must be logged in as an admin.');

  const parsed = createEmployeeSchema.safeParse({
    employeeCode: formData.get('employeeCode'),
    name: formData.get('name'),
    allowOffsite: formData.get('allowOffsite') ?? undefined,
  });

  if (!parsed.success) {
    return actionErr('BAD_REQUEST', parsed.error.issues[0]?.message ?? 'Invalid input.');
  }

  const [existing] = await db
    .select({ id: employeeTable.id })
    .from(employeeTable)
    .where(eq(employeeTable.employeeCode, parsed.data.employeeCode))
    .limit(1);

  if (existing) {
    return actionErr(
      'CONFLICT',
      `Employee code "${parsed.data.employeeCode}" is already in use.`
    );
  }

  const personalToken = generateToken(24);
  const [created] = await db
    .insert(employeeTable)
    .values({
      employeeCode: parsed.data.employeeCode,
      name: parsed.data.name,
      personalToken,
      allowOffsite: parsed.data.allowOffsite,
      isActive: true,
    })
    .returning();

  revalidatePath('/admin/employees');
  revalidatePath('/admin');
  return actionOk({
    success: true,
    employee: { id: created.id, name: created.name, employeeCode: created.employeeCode },
  });
}

export async function updateEmployee(
  formData: FormData
): Promise<ActionResult<{ success: true }>> {
  const admin = await getCurrentAdmin();
  if (!admin) return actionErr('UNAUTHORIZED', 'You must be logged in as an admin.');

  const parsed = updateEmployeeSchema.safeParse({
    employeeId: formData.get('employeeId'),
    employeeCode: formData.get('employeeCode'),
    name: formData.get('name'),
    allowOffsite: formData.get('allowOffsite') ?? undefined,
  });

  if (!parsed.success) {
    return actionErr('BAD_REQUEST', parsed.error.issues[0]?.message ?? 'Invalid input.');
  }

  const [updated] = await db
    .update(employeeTable)
    .set({
      employeeCode: parsed.data.employeeCode,
      name: parsed.data.name,
      allowOffsite: parsed.data.allowOffsite,
    })
    .where(eq(employeeTable.id, parsed.data.employeeId))
    .returning();

  if (!updated) return actionErr('NOT_FOUND', 'Employee not found.');

  revalidatePath('/admin/employees');
  return actionOk({ success: true });
}

export async function rotateEmployeeToken(
  employeeId: number
): Promise<ActionResult<{ success: true; employee: { id: number; name: string; personalToken: string } }>> {
  const admin = await getCurrentAdmin();
  if (!admin) return actionErr('UNAUTHORIZED', 'You must be logged in as an admin.');

  const parsedId = z.number().int().positive().safeParse(employeeId);
  if (!parsedId.success) return actionErr('BAD_REQUEST', 'Invalid employee ID.');

  const newPersonalToken = generateToken(24);
  const [updated] = await db
    .update(employeeTable)
    .set({ personalToken: newPersonalToken })
    .where(eq(employeeTable.id, parsedId.data))
    .returning({
      id: employeeTable.id,
      name: employeeTable.name,
      personalToken: employeeTable.personalToken,
    });

  if (!updated) return actionErr('NOT_FOUND', 'Employee not found.');

  revalidatePath('/admin/employees');
  return actionOk({ success: true, employee: updated });
}

export async function toggleArchiveEmployee(
  employeeId: number,
  archive: boolean
): Promise<ActionResult<{ success: true }>> {
  const admin = await getCurrentAdmin();
  if (!admin) return actionErr('UNAUTHORIZED', 'You must be logged in as an admin.');

  const parsedId = z.number().int().positive().safeParse(employeeId);
  if (!parsedId.success) return actionErr('BAD_REQUEST', 'Invalid employee ID.');

  const [updated] = await db
    .update(employeeTable)
    .set({
      isActive: !archive,
      archivedAt: archive ? new Date() : null,
    })
    .where(eq(employeeTable.id, parsedId.data))
    .returning({ id: employeeTable.id });

  if (!updated) return actionErr('NOT_FOUND', 'Employee not found.');

  revalidatePath('/admin/employees');
  revalidatePath('/admin');
  return actionOk({ success: true });
}

export async function enrollEmployeeFace(input: {
  employeeId: number;
  consentAccepted: true;
  samples: { label: string; vector: number[] }[];
}): Promise<
  ActionResult<{ success: true; employeeName: string; sampleCount: number }>
> {
  const admin = await getCurrentAdmin();
  if (!admin) return actionErr('UNAUTHORIZED', 'You must be logged in as an admin.');

  const parsed = enrollFaceSchema.safeParse(input);
  if (!parsed.success) {
    return actionErr('BAD_REQUEST', parsed.error.issues[0]?.message ?? 'Invalid face data.');
  }

  const [employee] = await db
    .select({ id: employeeTable.id, name: employeeTable.name })
    .from(employeeTable)
    .where(eq(employeeTable.id, parsed.data.employeeId))
    .limit(1);

  if (!employee) return actionErr('NOT_FOUND', 'Employee not found.');

  const modelVersion = getFaceModelVersion();
  const encryptedRows = parsed.data.samples.map((sample) => {
    const normalized = normalizeVector(sample.vector);
    const encrypted = encryptEmbedding(normalized);
    return {
      employeeId: parsed.data.employeeId,
      embeddingCiphertext: encrypted.ciphertext,
      encryptionIv: encrypted.iv,
      encryptionTag: encrypted.tag,
      modelVersion,
      sampleLabel: sample.label,
    };
  });

  await db
    .delete(employeeFaceEmbeddingTable)
    .where(eq(employeeFaceEmbeddingTable.employeeId, parsed.data.employeeId));

  await db.insert(employeeFaceEmbeddingTable).values(encryptedRows);

  await db
    .update(employeeTable)
    .set({ biometricConsentAt: new Date() })
    .where(eq(employeeTable.id, parsed.data.employeeId));

  await db.insert(auditLogsTable).values({
    actorAdminId: admin.id,
    action: 'ENROLL_FACE',
    targetType: 'employee',
    targetId: String(parsed.data.employeeId),
    metadata: {
      sampleCount: encryptedRows.length,
      modelVersion,
    },
  });

  revalidatePath('/admin/employees');
  return actionOk({
    success: true,
    employeeName: employee.name,
    sampleCount: encryptedRows.length,
  });
}

export async function wipeEmployeeFace(
  employeeId: number
): Promise<ActionResult<{ success: true }>> {
  const admin = await getCurrentAdmin();
  if (!admin) return actionErr('UNAUTHORIZED', 'You must be logged in as an admin.');

  const parsedId = z.number().int().positive().safeParse(employeeId);
  if (!parsedId.success) return actionErr('BAD_REQUEST', 'Invalid employee ID.');

  await db
    .delete(employeeFaceEmbeddingTable)
    .where(eq(employeeFaceEmbeddingTable.employeeId, parsedId.data));

  await db
    .update(employeeTable)
    .set({ biometricConsentAt: null })
    .where(eq(employeeTable.id, parsedId.data));

  await db.insert(auditLogsTable).values({
    actorAdminId: admin.id,
    action: 'DELETE_FACE',
    targetType: 'employee',
    targetId: String(parsedId.data),
    metadata: { reason: 'admin-wipe' },
  });

  revalidatePath('/admin/employees');
  return actionOk({ success: true });
}

export async function getEmployeesDirectory(input: {
  page?: number;
  pageSize?: number;
  sortBy?: EmployeeSortKey;
  sortDir?: 'asc' | 'desc';
  search?: string;
}): Promise<ActionResult<EmployeesDirectoryResponse>> {
  const admin = await getCurrentAdmin();
  if (!admin) return actionErr('UNAUTHORIZED', 'You must be logged in as an admin.');

  const parsed = getDirectorySchema.safeParse(input);
  if (!parsed.success) {
    return actionErr('BAD_REQUEST', parsed.error.issues[0]?.message ?? 'Invalid query.');
  }

  const data = await fetchEmployeesDirectory(parsed.data);
  return actionOk(data);
}
