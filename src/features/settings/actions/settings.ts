'use server';

import { revalidatePath } from 'next/cache';
import { cookies } from 'next/headers';
import { z } from 'zod';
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
import { actionErr, actionOk, type ActionResult } from '@/lib/action-result';
import { SESSION_COOKIE_NAME } from '@/lib/auth';
import { getCurrentAdmin } from '@/lib/session';

const updateOfficeSettingsSchema = z.object({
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
  spoofPolicy: z.enum(['STRICT_BLOCK', 'ALLOW_AND_FLAG']).default('ALLOW_AND_FLAG'),
  minAntispoofPercent: z.coerce.number().int().min(30).max(95).default(65),
});

export async function updateOfficeSettings(
  formData: FormData
): Promise<ActionResult<{ success: true }>> {
  const admin = await getCurrentAdmin();
  if (!admin) return actionErr('UNAUTHORIZED', 'You must be logged in as an admin.');

  const parsed = updateOfficeSettingsSchema.safeParse({
    officeName: formData.get('officeName'),
    latitude: formData.get('latitude'),
    longitude: formData.get('longitude'),
    radiusMeters: formData.get('radiusMeters'),
    maxGPSAccuracyMeters: formData.get('maxGPSAccuracyMeters'),
    geofenceEnabled: formData.get('geofenceEnabled') ?? undefined,
    allowedIpCidrs: formData.get('allowedIpCidrs') ?? undefined,
    audioMode: formData.get('audioMode'),
    earlyClockoutPolicy: formData.get('earlyClockoutPolicy'),
    spoofPolicy: formData.get('spoofPolicy') ?? 'ALLOW_AND_FLAG',
    minAntispoofPercent: formData.get('minAntispoofPercent') ?? 65,
  });

  if (!parsed.success) {
    return actionErr('BAD_REQUEST', parsed.error.issues[0]?.message ?? 'Invalid settings.');
  }

  const [existing] = await db
    .select({ id: officeSettingTable.id })
    .from(officeSettingTable)
    .orderBy(asc(officeSettingTable.id))
    .limit(1);

  const values = {
    officeName: parsed.data.officeName,
    latitude: parsed.data.latitude,
    longitude: parsed.data.longitude,
    radiusMeters: parsed.data.radiusMeters,
    maxGPSAccuracyMeters: parsed.data.maxGPSAccuracyMeters,
    geofenceEnabled: parsed.data.geofenceEnabled,
    allowedIpCidrs: parsed.data.allowedIpCidrs,
    audioMode: parsed.data.audioMode,
    earlyClockoutPolicy: parsed.data.earlyClockoutPolicy,
    spoofPolicy: parsed.data.spoofPolicy,
    minAntispoofScore: Number((parsed.data.minAntispoofPercent / 100).toFixed(2)),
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
      officeName: parsed.data.officeName,
      latitude: parsed.data.latitude,
      longitude: parsed.data.longitude,
      radiusMeters: parsed.data.radiusMeters,
      geofenceEnabled: parsed.data.geofenceEnabled,
      audioMode: parsed.data.audioMode,
    },
  });

  revalidatePath('/admin/settings');
  return actionOk({ success: true });
}

export async function wipeEverything(
  formData: FormData
): Promise<ActionResult<{ success: true }>> {
  const admin = await getCurrentAdmin();
  if (!admin) return actionErr('UNAUTHORIZED', 'You must be logged in as an admin.');

  if (admin.role !== 'SUPER_ADMIN') {
    return actionErr('FORBIDDEN', 'Only SUPER_ADMIN can wipe all system data.');
  }

  const confirmation = String(formData.get('confirmation') ?? '').trim();
  if (confirmation !== 'WIPE EVERYTHING') {
    return actionErr('BAD_REQUEST', 'Please type "WIPE EVERYTHING" exactly to confirm.');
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

  const cookieStore = await cookies();
  cookieStore.delete(SESSION_COOKIE_NAME);

  return actionOk({ success: true });
}
