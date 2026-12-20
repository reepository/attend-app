import { NextResponse } from 'next/server';
import { asc } from 'drizzle-orm';
import { db } from '@/db';
import { companyHolidaysTable } from '@/db/schema';
import { getCurrentAdmin } from '@/lib/session';

export interface CompanyHolidayRow {
  id: number;
  date: string;
  name: string;
}

export interface HolidaysApiResponse {
  holidays: CompanyHolidayRow[];
}

export async function GET() {
  const admin = await getCurrentAdmin();
  if (!admin) {
    return NextResponse.json({ error: 'Admin session required.' }, { status: 401 });
  }

  const holidays = await db
    .select({
      id: companyHolidaysTable.id,
      date: companyHolidaysTable.date,
      name: companyHolidaysTable.name,
    })
    .from(companyHolidaysTable)
    .orderBy(asc(companyHolidaysTable.date));

  return NextResponse.json({ holidays } satisfies HolidaysApiResponse, {
    headers: { 'Cache-Control': 'no-store' },
  });
}

