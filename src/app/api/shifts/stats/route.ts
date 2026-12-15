import { NextResponse } from 'next/server';
import { count, eq, gte, isNull } from 'drizzle-orm';
import { db } from '@/db';
import { employeeShiftsTable, shiftsTable } from '@/db/schema';
import { getCurrentAdmin } from '@/lib/session';
import { formatBusinessDate } from '@/lib/shifts';

export interface ShiftStatsResponse {
  todayStr: string;
  scheduledTodayCount: number;
  upcomingShiftsCount: number;
  activeTemplatesCount: number;
  overtimeEnabledCount: number;
}

export async function GET() {
  const admin = await getCurrentAdmin();
  if (!admin) {
    return NextResponse.json({ error: 'Admin session required.' }, { status: 401 });
  }

  const todayStr = formatBusinessDate();

  const [upcomingShifts, [{ value: activeTemplatesCount }]] = await Promise.all([
    db
      .select({
        shiftDate: employeeShiftsTable.shiftDate,
        allowOvertime: employeeShiftsTable.allowOvertime,
      })
      .from(employeeShiftsTable)
      .where(gte(employeeShiftsTable.shiftDate, todayStr)),
    db
      .select({ value: count() })
      .from(shiftsTable)
      .where(isNull(shiftsTable.archivedAt)),
  ]);

  const scheduledTodayCount = upcomingShifts.filter((s) => s.shiftDate === todayStr).length;
  const overtimeEnabledCount = upcomingShifts.filter((s) => s.allowOvertime).length;

  const payload: ShiftStatsResponse = {
    todayStr,
    scheduledTodayCount,
    upcomingShiftsCount: upcomingShifts.length,
    activeTemplatesCount,
    overtimeEnabledCount,
  };

  return NextResponse.json(payload, {
    headers: { 'Cache-Control': 'no-store' },
  });
}

