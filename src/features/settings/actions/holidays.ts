'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { eq } from 'drizzle-orm';
import { db } from '@/db';
import { companyHolidaysTable } from '@/db/schema';
import { actionErr, actionOk, type ActionResult } from '@/lib/action-result';
import { getCurrentAdmin } from '@/lib/session';

const createHolidaySchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be YYYY-MM-DD'),
  name: z.string().trim().min(2, 'Holiday name is required').max(100),
});

export async function createCompanyHoliday(formData: FormData): Promise<
  ActionResult<{ success: true; holiday: { id: number; date: string; name: string } }>
> {
  const admin = await getCurrentAdmin();
  if (!admin) return actionErr('UNAUTHORIZED', 'Admin session required.');

  const parsed = createHolidaySchema.safeParse({
    date: formData.get('date'),
    name: formData.get('name'),
  });

  if (!parsed.success) {
    return actionErr('BAD_REQUEST', parsed.error.issues[0]?.message ?? 'Invalid holiday input.');
  }

  const [existing] = await db
    .select({ id: companyHolidaysTable.id })
    .from(companyHolidaysTable)
    .where(eq(companyHolidaysTable.date, parsed.data.date))
    .limit(1);

  if (existing) {
    return actionErr('CONFLICT', 'A company holiday is already registered for that date.');
  }

  const [created] = await db
    .insert(companyHolidaysTable)
    .values({
      date: parsed.data.date,
      name: parsed.data.name,
    })
    .returning({
      id: companyHolidaysTable.id,
      date: companyHolidaysTable.date,
      name: companyHolidaysTable.name,
    });

  revalidatePath('/admin/settings');
  revalidatePath('/admin/shifts');
  revalidatePath('/admin/payroll');
  revalidatePath('/admin');

  return actionOk({ success: true, holiday: created });
}

export async function deleteCompanyHoliday(
  holidayId: number
): Promise<ActionResult<{ success: true }>> {
  const admin = await getCurrentAdmin();
  if (!admin) return actionErr('UNAUTHORIZED', 'Admin session required.');

  const parsedId = z.number().int().positive().safeParse(holidayId);
  if (!parsedId.success) return actionErr('BAD_REQUEST', 'Invalid holiday ID.');

  await db.delete(companyHolidaysTable).where(eq(companyHolidaysTable.id, parsedId.data));

  revalidatePath('/admin/settings');
  revalidatePath('/admin/shifts');
  revalidatePath('/admin/payroll');
  revalidatePath('/admin');

  return actionOk({ success: true });
}

