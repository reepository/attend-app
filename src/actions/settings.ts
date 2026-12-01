import { ActionError, defineAction } from 'astro:actions';
import { z } from 'astro/zod';
import { asc, eq } from 'drizzle-orm';
import { db } from '@/db';
import {
  adminSessionTable,
  adminTable,
  attendanceLogsTable,
  auditLogsTable,
  employeeFaceEmbeddingTable,
  employeeShiftsTable,
  employeeTable,
  officeSettingTable,
  shiftsTable,
} from '@/db/schema';
import { SESSION_COOKIE_NAME } from '@/lib/auth';

const requireAdmin = (locals: App.Locals) => {
  if (!locals.admin) {
    throw new ActionError({
      code: 'UNAUTHORIZED',
      message: 'You must be logged in as an admin.',
    });
  }
  return locals.admin;
};

export const settingsActions = {
  updateOfficeSettings: defineAction({
    accept: 'form',
    input: z.object({
      officeName: z.string().trim().min(2, 'Office name must be at least 2 characters'),
      latitude: z.coerce.number().min(-90).max(90),
      longitude: z.coerce.number().min(-180).max(180),
      radiusMeters: z.coerce.number().int().min(10).max(10000),
      maxGPSAccuracyMeters: z.coerce.number().int().min(10).max(5000),
      geofenceEnabled: z
        .enum(['true', 'false', 'on'])
        .nullish()
        .transform((val) => val === 'true' || val === 'on'),
      allowedIpCidrs: z
        .string()
        .nullish()
        .transform((val) => val?.trim() || null),
      audioMode: z.enum([
        'CHIMES_ONLY',
        'CHIMES_AND_VOICE',
        'CUSTOM_AUDIO_FILES',
        'SILENT_VISUAL_ONLY',
      ]),
      earlyClockoutPolicy: z.enum(['ALLOW_AND_FLAG', 'REQUIRE_ADMIN']),
    }),
    handler: async (input, context) => {
      const admin = requireAdmin(context.locals);

      const [existing] = await db
        .select({ id: officeSettingTable.id })
        .from(officeSettingTable)
        .orderBy(asc(officeSettingTable.id))
        .limit(1);

      const values = {
        officeName: input.officeName,
        latitude: input.latitude,
        longitude: input.longitude,
        radiusMeters: input.radiusMeters,
        maxGPSAccuracyMeters: input.maxGPSAccuracyMeters,
        geofenceEnabled: input.geofenceEnabled,
        allowedIpCidrs: input.allowedIpCidrs,
        audioMode: input.audioMode,
        earlyClockoutPolicy: input.earlyClockoutPolicy,
        updatedAt: new Date(),
      };

      let savedId: number;
      if (existing) {
        await db
          .update(officeSettingTable)
          .set(values)
          .where(eq(officeSettingTable.id, existing.id));
        savedId = existing.id;
      } else {
        const [inserted] = await db
          .insert(officeSettingTable)
          .values(values)
          .returning({ id: officeSettingTable.id });
        savedId = inserted.id;
      }

      await db.insert(auditLogsTable).values({
        actorAdminId: admin.id,
        action: 'UPDATE_GEOFENCE',
        targetType: 'office_settings',
        targetId: String(savedId),
        metadata: {
          officeName: input.officeName,
          latitude: input.latitude,
          longitude: input.longitude,
          radiusMeters: input.radiusMeters,
          geofenceEnabled: input.geofenceEnabled,
          audioMode: input.audioMode,
        },
      });

      return { success: true };
    },
  }),

  /**
   * Factory reset: wipes all database tables and resets the app back to /setup.
   * Restricted strictly to SUPER_ADMIN with explicit confirmation text.
   */
  wipeEverything: defineAction({
    accept: 'form',
    input: z.object({
      confirmation: z.string().trim(),
    }),
    handler: async (input, context) => {
      const admin = requireAdmin(context.locals);
      if (admin.role !== 'SUPER_ADMIN') {
        throw new ActionError({
          code: 'FORBIDDEN',
          message: 'Only SUPER_ADMIN can wipe all system data.',
        });
      }

      if (input.confirmation !== 'WIPE EVERYTHING') {
        throw new ActionError({
          code: 'BAD_REQUEST',
          message: 'Please type "WIPE EVERYTHING" exactly to confirm.',
        });
      }

      await db.delete(attendanceLogsTable);
      await db.delete(employeeShiftsTable);
      await db.delete(employeeFaceEmbeddingTable);
      await db.delete(employeeTable);
      await db.delete(shiftsTable);
      await db.delete(officeSettingTable);
      await db.delete(auditLogsTable);
      await db.delete(adminSessionTable);
      await db.delete(adminTable);

      context.cookies.delete(SESSION_COOKIE_NAME, { path: '/' });

      return { success: true };
    },
  }),
};

