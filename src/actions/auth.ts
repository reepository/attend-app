'use server';

import { revalidatePath } from 'next/cache';
import { cookies } from 'next/headers';
import { z } from 'zod';
import { count, eq, sql } from 'drizzle-orm';
import { db } from '@/db';
import { adminSessionTable, adminTable, auditLogsTable } from '@/db/schema';
import { actionErr, actionOk, type ActionResult } from '@/lib/action-result';
import {
  SESSION_COOKIE_NAME,
  createAdminSession,
  deleteAdminSession,
  hashPassword,
  verifyHash,
} from '@/lib/auth';
import { checkRateLimit, resetRateLimit } from '@/lib/rate-limit';
import { getCurrentAdmin, getRequestClientIp, getRequestUserAgent } from '@/lib/session';

const LOGIN_WINDOW_MS = 15 * 60 * 1000;

const getMaxLoginAttempts = () =>
  parseInt(process.env.LOGIN_MAX_ATTEMPTS_PER_15M ?? '5', 10);

const passwordSchema = z
  .string()
  .min(1, 'Password is required')
  .regex(/^\S+$/, 'Password must not contain spaces')
  .min(8, 'Password must be at least 8 characters')
  .regex(/[a-z]/, 'Password must include at least one lowercase letter')
  .regex(/[A-Z]/, 'Password must include at least one uppercase letter')
  .regex(/[0-9]/, 'Password must include at least one number')
  .regex(/[^A-Za-z0-9\s]/, 'Password must include at least one special character');

const setupSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters'),
  email: z.email('Please enter a valid email').trim(),
  password: passwordSchema,
});

const loginSchema = z.object({
  email: z.email('Please enter a valid email').trim(),
  password: passwordSchema,
});

const createAdminSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters'),
  email: z.email('Please enter a valid email').trim(),
  password: passwordSchema,
  role: z.enum(['ADMIN', 'SUPER_ADMIN']).default('ADMIN'),
});

const revokeAdminSchema = z.object({
  targetAdminId: z.coerce.number().int().positive(),
  isActive: z
    .enum(['true', 'false'])
    .nullish()
    .transform((val) => {
      if (!val) return undefined;
      return val === 'true';
    }),
});

export async function setupInitialAdmin(
  formData: FormData
): Promise<ActionResult<{ success: true }>> {
  const parsed = setupSchema.safeParse({
    name: formData.get('name'),
    email: formData.get('email'),
    password: formData.get('password'),
  });

  if (!parsed.success) {
    return actionErr('BAD_REQUEST', parsed.error.issues[0]?.message ?? 'Invalid input.');
  }

  const clientIp = await getRequestClientIp();
  const rate = checkRateLimit(`setup:${clientIp}`, 5, LOGIN_WINDOW_MS);

  if (!rate.allowed) {
    return actionErr(
      'TOO_MANY_REQUESTS',
      `Too many attempts. Please try again in ${Math.ceil(rate.retryAfterSeconds / 60)} minutes`
    );
  }

  const [{ value: adminCount }] = await db.select({ value: count() }).from(adminTable);
  if (adminCount > 0) {
    return actionErr('FORBIDDEN', 'Initial setup already completed and locked');
  }

  const passwordHash = await hashPassword(parsed.data.password);
  const normalizedEmail = parsed.data.email.toLowerCase();

  const [newAdmin] = await db
    .insert(adminTable)
    .values({
      email: normalizedEmail,
      name: parsed.data.name,
      passwordHash,
      role: 'SUPER_ADMIN',
      sessionVersion: 1,
      isActive: true,
    })
    .returning();

  await db.insert(auditLogsTable).values({
    actorAdminId: newAdmin.id,
    action: 'BOOTSTRAP_ADMIN',
    targetType: 'admin',
    targetId: String(newAdmin.id),
    metadata: { email: newAdmin.email, source: 'web-setup' },
  });

  const userAgent = await getRequestUserAgent();
  const { token, expiresAt } = await createAdminSession(
    newAdmin.id,
    newAdmin.sessionVersion,
    userAgent
  );

  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE_NAME, token, {
    path: '/',
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    expires: expiresAt,
  });

  return actionOk({ success: true });
}

export async function loginAdmin(formData: FormData): Promise<
  ActionResult<{
    success: true;
    admin: { id: number; name: string; email: string; role: string };
  }>
> {
  const parsed = loginSchema.safeParse({
    email: formData.get('email'),
    password: formData.get('password'),
  });

  if (!parsed.success) {
    return actionErr('BAD_REQUEST', parsed.error.issues[0]?.message ?? 'Invalid credentials.');
  }

  const clientIp = await getRequestClientIp();
  const rateKey = `login:${clientIp}`;
  const rate = checkRateLimit(rateKey, getMaxLoginAttempts(), LOGIN_WINDOW_MS);

  if (!rate.allowed) {
    return actionErr(
      'TOO_MANY_REQUESTS',
      `Too many login attempts. Please try again in ${Math.ceil(rate.retryAfterSeconds / 60)} minutes`
    );
  }

  const normalizedEmail = parsed.data.email.toLowerCase();
  const [admin] = await db
    .select()
    .from(adminTable)
    .where(eq(adminTable.email, normalizedEmail))
    .limit(1);

  if (!admin || !admin.isActive) {
    return actionErr(
      'UNAUTHORIZED',
      'This email is not registered yet. Please contact SUPER_ADMIN to create an account'
    );
  }

  const isValidPassword = await verifyHash(parsed.data.password, admin.passwordHash);
  if (!isValidPassword) {
    return actionErr('UNAUTHORIZED', 'Password does not match. Please try again.');
  }

  resetRateLimit(rateKey);

  const userAgent = await getRequestUserAgent();
  const { token, expiresAt } = await createAdminSession(
    admin.id,
    admin.sessionVersion,
    userAgent
  );

  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE_NAME, token, {
    path: '/',
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    expires: expiresAt,
  });

  return actionOk({
    success: true,
    admin: {
      id: admin.id,
      name: admin.name,
      email: admin.email,
      role: admin.role,
    },
  });
}

export async function logoutAdmin(): Promise<ActionResult<{ success: true }>> {
  const cookieStore = await cookies();
  const rawToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (rawToken) await deleteAdminSession(rawToken);
  cookieStore.delete(SESSION_COOKIE_NAME);
  return actionOk({ success: true });
}

export async function createAdmin(formData: FormData): Promise<
  ActionResult<{
    success: true;
    admin: { id: number; name: string; email: string; role: string };
  }>
> {
  const currentAdmin = await getCurrentAdmin();
  if (!currentAdmin || currentAdmin.role !== 'SUPER_ADMIN') {
    return actionErr('FORBIDDEN', 'Only SUPER_ADMIN can create new admin accounts.');
  }

  const parsed = createAdminSchema.safeParse({
    name: formData.get('name'),
    email: formData.get('email'),
    password: formData.get('password'),
    role: formData.get('role') ?? 'ADMIN',
  });

  if (!parsed.success) {
    return actionErr('BAD_REQUEST', parsed.error.issues[0]?.message ?? 'Invalid input.');
  }

  const normalizedEmail = parsed.data.email.toLowerCase();
  const [existing] = await db
    .select({ id: adminTable.id })
    .from(adminTable)
    .where(eq(adminTable.email, normalizedEmail))
    .limit(1);

  if (existing) {
    return actionErr('CONFLICT', 'An admin with this email already exists.');
  }

  const passwordHash = await hashPassword(parsed.data.password);
  const [created] = await db
    .insert(adminTable)
    .values({
      name: parsed.data.name,
      email: normalizedEmail,
      passwordHash,
      role: parsed.data.role,
      isActive: true,
      sessionVersion: 1,
    })
    .returning({
      id: adminTable.id,
      name: adminTable.name,
      email: adminTable.email,
      role: adminTable.role,
    });

  await db.insert(auditLogsTable).values({
    actorAdminId: currentAdmin.id,
    action: 'CREATE_ADMIN',
    targetType: 'admin',
    targetId: String(created.id),
    metadata: { email: normalizedEmail, role: parsed.data.role },
  });

  revalidatePath('/admin/admins');
  return actionOk({ success: true, admin: created });
}

export async function revokeAdminSession(
  formData: FormData
): Promise<ActionResult<{ success: true }>> {
  const currentAdmin = await getCurrentAdmin();
  if (!currentAdmin || currentAdmin.role !== 'SUPER_ADMIN') {
    return actionErr('FORBIDDEN', 'Only SUPER_ADMIN can manage admin sessions.');
  }

  const parsed = revokeAdminSchema.safeParse({
    targetAdminId: formData.get('targetAdminId'),
    isActive: formData.get('isActive') ?? undefined,
  });

  if (!parsed.success) {
    return actionErr('BAD_REQUEST', parsed.error.issues[0]?.message ?? 'Invalid input.');
  }

  if (parsed.data.targetAdminId === currentAdmin.id && parsed.data.isActive === false) {
    return actionErr('FORBIDDEN', 'You cannot deactivate your own account.');
  }

  await db
    .update(adminTable)
    .set({
      sessionVersion: sql`${adminTable.sessionVersion} + 1`,
      ...(parsed.data.isActive !== undefined ? { isActive: parsed.data.isActive } : {}),
      updatedAt: new Date(),
    })
    .where(eq(adminTable.id, parsed.data.targetAdminId));

  await db
    .delete(adminSessionTable)
    .where(eq(adminSessionTable.adminId, parsed.data.targetAdminId));

  revalidatePath('/admin/admins');
  return actionOk({ success: true });
}
