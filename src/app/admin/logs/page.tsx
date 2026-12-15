import type { Metadata } from 'next';
import { and, asc, desc, eq, gte, lte, type SQL } from 'drizzle-orm';
import { LogsClient, type AttendanceLogViewRow } from '@/components/admin/logs-client';
import { db } from '@/db';
import {
  attendanceLogsTable,
  employeeShiftsTable,
  employeeTable,
  shiftsTable,
} from '@/db/schema';
import { formatBusinessDate, getBusinessTimezone } from '@/lib/shifts';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Attend - Attendance Logs',
};

export default async function AdminLogsPage({
  searchParams,
}: {
  searchParams: Promise<{
    from?: string;
    to?: string;
    status?: string;
    employeeId?: string;
  }>;
}) {
  const params = await searchParams;
  const businessTz = getBusinessTimezone();
  const todayStr = formatBusinessDate(new Date(), businessTz);

  const fromDate = params.from || todayStr;
  const toDate = params.to || todayStr;
  const statusFilter = params.status || '';
  const employeeIdParam = params.employeeId || '';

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

  const exportQuery = new URLSearchParams({
    from: fromDate,
    to: toDate,
    ...(statusFilter ? { status: statusFilter } : {}),
    ...(employeeIdParam ? { employeeId: employeeIdParam } : {}),
  }).toString();

  return (
    <LogsClient
      logs={logs}
      employees={employees}
      businessTz={businessTz}
      fromDate={fromDate}
      toDate={toDate}
      statusFilter={statusFilter}
      employeeIdParam={employeeIdParam}
      exportQuery={exportQuery}
    />
  );
}

