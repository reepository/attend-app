import { ActionError, defineAction } from 'astro:actions';
import { z } from 'astro/zod';
import { count, eq, sql } from 'drizzle-orm';
import { db } from '@/db';
import { adminSessionTable, adminTable, auditLogsTable } from '@/db/schema';
import {
  SESSION_COOKIE_NAME,
  createAdminSession,
  deleteAdminSession,
  hashPassword,
  verifyHash,
} from '@/lib/auth';
import { checkRateLimit, resetRateLimit } from '@/lib/rate-limit';

const LOGIN_WINDOW_MS = 15 * 60 * 1000; // 15 minutes

const getMaxLoginAttempts = () => {
  return parseInt(
    import.meta.env?.LOGIN_MAX_ATTEMPTS_PER_15M ?? process.env.LOGIN_MAX_ATTEMPTS_PER_15M ?? '5',
    10
  );
};

const passwordSchema = z
  .string()
  .min(1, 'Password is required')
  .regex(/^\S+$/, 'Password must not contain spaces')
  .min(8, 'Password must be at least 8 characters')
  .regex(/[a-z]/, 'Password must include at least one lowercase letter')
  .regex(/[A-Z]/, 'Password must include at least one uppercase letter')
  .regex(/[0-9]/, 'Password must include at least one number')
  .regex(/[^A-Za-z0-9\s]/, 'Password must include at least one special character');

export const authActions = {
  setupInitialAdmin: defineAction({
    accept: 'form',
    input: z.object({
      name: z.string().trim().min(2, 'Name must be at least 2 characters'),
      email: z.email('Please enter a valid email').trim(),
      password: passwordSchema,
    }),
    handler: async (input, context) => {
      const clientIp = context.clientAddress || 'unknown';
      const rate = checkRateLimit(`setup:${clientIp}`, 5, LOGIN_WINDOW_MS);

      if (!rate.allowed) {
        throw new ActionError({
          code: 'TOO_MANY_REQUESTS',
          message: `Too many attempts. Please try again in ${Math.ceil(rate.retryAfterSeconds / 60)} minutes`,
        });
      }

      const [{ value: adminCount }] = await db.select({ value: count() }).from(adminTable);
      if (adminCount > 0) {
        throw new ActionError({
          code: 'FORBIDDEN',
          message: 'Initial setup already completed and locked',
        });
      }

      const passwordHash = await hashPassword(input.password);
      const normalizedEmail = input.email.toLowerCase();

      const [newAdmin] = await db
        .insert(adminTable)
        .values({
          email: normalizedEmail,
          name: input.name,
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

      const userAgent = context.request.headers.get('user-agent');
      const { token, expiresAt } = await createAdminSession(
        newAdmin.id,
        newAdmin.sessionVersion,
        userAgent
      );

      context.cookies.set(SESSION_COOKIE_NAME, token, {
        path: '/',
        httpOnly: true,
        secure: import.meta.env?.PROD,
        sameSite: 'lax',
        expires: expiresAt,
      });

      return { success: true };
    },
  }),
  loginAdmin: defineAction({
    accept: 'form',
    input: z.object({
      email: z.email('Please enter a valid email').trim(),
      password: passwordSchema,
    }),
    handler: async (input, context) => {
      const clientIp = context.clientAddress || 'unknown';
      const rateKey = `login:${clientIp}`;
      const rate = checkRateLimit(rateKey, getMaxLoginAttempts(), LOGIN_WINDOW_MS);

      if (!rate.allowed) {
        throw new ActionError({
          code: 'TOO_MANY_REQUESTS',
          message: `Too many login attempts. Please try again in ${Math.ceil(rate.retryAfterSeconds / 60)} minutes`,
        });
      }

      const normalizedEmail = input.email.toLowerCase();
      const [admin] = await db
        .select()
        .from(adminTable)
        .where(eq(adminTable.email, normalizedEmail))
        .limit(1);

      if (!admin || !admin.isActive) {
        throw new ActionError({
          code: 'UNAUTHORIZED',
          message:
            'This email is not registered yet. Please contact SUPER_ADMIN to create an account',
        });
      }

      const isValidPassword = await verifyHash(input.password, admin.passwordHash);
      if (!isValidPassword) {
        throw new ActionError({
          code: 'UNAUTHORIZED',
          message: 'Password does not match. Please try again.',
        });
      }

      resetRateLimit(rateKey);

      const userAgent = context.request.headers.get('user-agent');
      const { token, expiresAt } = await createAdminSession(
        admin.id,
        admin.sessionVersion,
        userAgent
      );

      context.cookies.set(SESSION_COOKIE_NAME, token, {
        path: '/',
        httpOnly: true,
        secure: import.meta.env?.PROD,
        sameSite: 'lax',
        expires: expiresAt,
      });

      return {
        success: true,
        admin: {
          id: admin.id,
          name: admin.name,
          email: admin.email,
          role: admin.role,
        },
      };
    },
  }),
  logoutAdmin: defineAction({
    accept: 'form',
    handler: async (_input, context) => {
      const rawToken = context.cookies.get(SESSION_COOKIE_NAME)?.value;
      if (rawToken) await deleteAdminSession(rawToken);
      context.cookies.delete(SESSION_COOKIE_NAME, { path: '/' });
      context.locals.admin = null;
      return { success: true };
    },
  }),
  createAdmin: defineAction({
    accept: 'form',
    input: z.object({
      name: z.string().trim().min(2, 'Name must be at least 2 characters'),
      email: z.email('Please enter a valid email').trim(),
      password: passwordSchema,
      role: z.enum(['ADMIN', 'SUPER_ADMIN']).default('ADMIN'),
    }),
    handler: async (input, context) => {
      const currentAdmin = context.locals.admin;

      if (!currentAdmin || currentAdmin.role !== 'SUPER_ADMIN') {
        throw new ActionError({
          code: 'FORBIDDEN',
          message: 'Only SUPER_ADMIN can create new admin accounts.',
        });
      }

      const normalizedEmail = input.email.toLowerCase();
      const [exisiting] = await db
        .select({ id: adminTable.id })
        .from(adminTable)
        .where(eq(adminTable.email, normalizedEmail))
        .limit(1);

      if (exisiting) {
        throw new ActionError({
          code: 'CONFLICT',
          message: 'An admin with this email already exist',
        });
      }

      const passwordHash = await hashPassword(input.password);
      const [created] = await db
        .insert(adminTable)
        .values({
          name: input.name,
          email: normalizedEmail,
          passwordHash,
          role: input.role,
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
        metadata: { email: normalizedEmail, role: input.role },
      });

      return { success: true, admin: created };
    },
  }),
  revokeAdminSession: defineAction({
    accept: 'form',
    input: z.object({
      targetAdminId: z.coerce.number().int().positive(),
      isActive: z
        .enum(['true', 'false'])
        .optional()
        .transform((val) => {
          if (!val) return undefined;
          return val === 'true';
        }),
    }),
    handler: async (input, context) => {
      const currentAdmin = context.locals.admin;
      if (!currentAdmin || currentAdmin.role !== 'SUPER_ADMIN') {
        throw new ActionError({
          code: 'FORBIDDEN',
          message: 'Only SUPER_ADMIN can manage admin sessions.',
        });
      }

      if (input.targetAdminId === currentAdmin.id && input.isActive === false) {
        throw new ActionError({
          code: 'FORBIDDEN',
          message: 'You cannot deactivate your own account.',
        });
      }

      await db
        .update(adminTable)
        .set({
          sessionVersion: sql`${adminTable.sessionVersion} + 1`,
          ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
          updatedAt: new Date(),
        })
        .where(eq(adminTable.id, input.targetAdminId));

      await db.delete(adminSessionTable).where(eq(adminSessionTable.adminId, input.targetAdminId));

      return { success: true };
    },
  }),
};
