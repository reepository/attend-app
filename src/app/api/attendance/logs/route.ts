import { NextResponse, type NextRequest } from 'next/server';
import { and, asc, desc, eq, gte, lte, type SQL } from 'drizzle-orm';
import { db } from '@/db';
import {
  attendanceLogsTable,
  employeeShiftsTable,
  employeeTable,
  shiftsTable,
} from '@/db/schema';
import type { AttendanceLogViewRow } from '@/features/attendance';
import { getCurrentAdmin } from '@/lib/session';
import { formatBusinessDate, getBusinessTimezone } from '@/lib/shifts';

export interface AttendanceLogsApiResponse {
  logs: AttendanceLogViewRow[];
  employees: { id: number; name: string; employeeCode: string }[];
  businessTz: string;
  todayStr: string;
  fromDate: string;
  toDate: string;
  stats: {
    totalCount: number;
    completedCount: number;
    missingClockOutCount: number;
    pendingOvertimeCount: number;
  };
}

export async function GET(request: NextRequest) {
  const admin = await getCurrentAdmin();
  if (!admin) {
    return NextResponse.json({ error: 'Admin session required.' }, { status: 401 });
  }

  const businessTz = getBusinessTimezone();
  const todayStr = formatBusinessDate(new Date(), businessTz);
  const { searchParams } = request.nextUrl;

  const fromDate = searchParams.get('from') || todayStr;
  const toDate = searchParams.get('to') || todayStr;
  const statusFilter = searchParams.get('status') || '';
  const employeeIdParam = searchParams.get('employeeId') || '';

  const conditions: SQL[] = [
    gte(employeeShiftsTable.shiftDate, fromDate),
    lte(employeeShiftsTable.shiftDate, toDate),
  ];

  if (
    statusFilter === 'CLOCKED_IN' ||
    statusFilter === 'CLOCKED_OUT' ||
    statusFilter === 'MISSING_CLOCK_OUT' ||
    statusFilter === 'EXCUSED'
  ) {
    conditions.push(eq(attendanceLogsTable.status, statusFilter));
  }

  const empId = Number(employeeIdParam);
  if (employeeIdParam && Number.isInteger(empId) && empId > 0) {
    conditions.push(eq(employeeTable.id, empId));
  }

  const [employees, rawLogs] = await Promise.all([
    db
      .select({
        id: employeeTable.id,
        name: employeeTable.name,
        employeeCode: employeeTable.employeeCode,
      })
      .from(employeeTable)
      .orderBy(asc(employeeTable.name)),
    db
      .select({
        employeeShiftId: employeeShiftsTable.id,
        shiftDate: employeeShiftsTable.shiftDate,
        employeeName: employeeTable.name,
        employeeCode: employeeTable.employeeCode,
        shiftName: shiftsTable.name,
        startTime: shiftsTable.startTime,
        endTime: shiftsTable.endTime,
        logId: attendanceLogsTable.id,
        clockInAt: attendanceLogsTable.clockInAt,
        clockOutAt: attendanceLogsTable.clockOutAt,
        clockInDistanceMeters: attendanceLogsTable.clockInDistanceMeters,
        clockOutDistanceMeters: attendanceLogsTable.clockOutDistanceMeters,
        status: attendanceLogsTable.status,
        punctuality: attendanceLogsTable.punctuality,
        lateMinutes: attendanceLogsTable.lateMinutes,
        regularMinutes: attendanceLogsTable.regularMinutes,
        rawOvertimeMinutes: attendanceLogsTable.rawOvertimeMinutes,
        approvedOvertimeMinutes: attendanceLogsTable.approvedOvertimeMinutes,
        overtimeStatus: attendanceLogsTable.overtimeStatus,
        punchSource: attendanceLogsTable.punchSource,
        adminNote: attendanceLogsTable.adminNote,
      })
      .from(employeeShiftsTable)
      .innerJoin(employeeTable, eq(employeeShiftsTable.employeeId, employeeTable.id))
      .innerJoin(shiftsTable, eq(employeeShiftsTable.shiftId, shiftsTable.id))
      .leftJoin(
        attendanceLogsTable,
        eq(attendanceLogsTable.employeeShiftId, employeeShiftsTable.id)
      )
      .where(and(...conditions))
      .orderBy(desc(employeeShiftsTable.shiftDate), asc(employeeShiftsTable.startAtUTC)),
  ]);

  const formatTime = (date: Date | null): string => {
    if (!date) return '—';
    return date.toLocaleTimeString('en-GB', {
      timeZone: businessTz,
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  const logs: AttendanceLogViewRow[] = rawLogs.map((r) => ({
    employeeShiftId: r.employeeShiftId,
    shiftDate: r.shiftDate,
    employeeName: r.employeeName,
    employeeCode: r.employeeCode,
    shiftName: r.shiftName,
    startTime: r.startTime,
    endTime: r.endTime,
    logId: r.logId,
    clockInFormatted: formatTime(r.clockInAt),
    clockOutFormatted: formatTime(r.clockOutAt),
    clockInInputDefault: r.clockInAt ? formatTime(r.clockInAt) : r.startTime.slice(0, 5),
    clockOutInputDefault: r.clockOutAt ? formatTime(r.clockOutAt) : r.endTime.slice(0, 5),
    clockInDistanceMeters: r.clockInDistanceMeters,
    clockOutDistanceMeters: r.clockOutDistanceMeters,
    status: r.status,
    punctuality: r.punctuality,
    lateMinutes: r.lateMinutes,
    regularMinutes: r.regularMinutes,
    rawOvertimeMinutes: r.rawOvertimeMinutes,
    approvedOvertimeMinutes: r.approvedOvertimeMinutes,
    overtimeStatus: r.overtimeStatus,
    punchSource: r.punchSource,
    adminNote: r.adminNote,
  }));

  const completedCount = logs.filter((l) => l.status === 'CLOCKED_OUT').length;
  const missingClockOutCount = logs.filter((l) => l.status === 'MISSING_CLOCK_OUT').length;
  const pendingOvertimeCount = logs.filter((l) => l.overtimeStatus === 'PENDING').length;

  const payload: AttendanceLogsApiResponse = {
    logs,
    employees,
    businessTz,
    todayStr,
    fromDate,
    toDate,
    stats: {
      totalCount: logs.length,
      completedCount,
      missingClockOutCount,
      pendingOvertimeCount,
    },
  };

  return NextResponse.json(payload, {
    headers: { 'Cache-Control': 'no-store' },
  });
}

