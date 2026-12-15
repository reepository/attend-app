import { NextResponse } from 'next/server';
import { count, eq } from 'drizzle-orm';
import { db } from '@/db';
import { attendanceLogsTable, employeeShiftsTable, employeeTable } from '@/db/schema';
import { getCurrentAdmin } from '@/lib/session';
import { formatBusinessDate } from '@/lib/shifts';

export interface DashboardStatsResponse {
  todayStr: string;
  activeEmployeeCount: number;
  scheduledTodayCount: number;
  clockedInCount: number;
  lateCount: number;
}

export async function GET() {
  const admin = await getCurrentAdmin();
  if (!admin) {
    return NextResponse.json({ error: 'Admin session required.' }, { status: 401 });
  }

  const todayStr = formatBusinessDate();

  const [[{ value: activeEmployeeCount }], todayStatsRows] = await Promise.all([
    db
      .select({ value: count() })
      .from(employeeTable)
      .where(eq(employeeTable.isActive, true)),
    db
      .select({
        status: attendanceLogsTable.status,
        punctuality: attendanceLogsTable.punctuality,
      })
      .from(employeeShiftsTable)
      .leftJoin(attendanceLogsTable, eq(attendanceLogsTable.employeeShiftId, employeeShiftsTable.id))
      .where(eq(employeeShiftsTable.shiftDate, todayStr)),
  ]);

  const clockedInCount = todayStatsRows.filter(
    (r) => r.status === 'CLOCKED_IN' || r.status === 'CLOCKED_OUT'
  ).length;
  const lateCount = todayStatsRows.filter((r) => r.punctuality === 'LATE').length;

  const payload: DashboardStatsResponse = {
    todayStr,
    activeEmployeeCount,
    scheduledTodayCount: todayStatsRows.length,
    clockedInCount,
    lateCount,
  };

  return NextResponse.json(payload, {
    headers: { 'Cache-Control': 'no-store' },
  });
}

