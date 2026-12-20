import { NextResponse, type NextRequest } from 'next/server';
import { and, asc, desc, eq, gte, lte, type SQL } from 'drizzle-orm';
import { db } from '@/db';
import {
  attendanceLogsTable,
  auditLogsTable,
  employeeShiftsTable,
  employeeTable,
  shiftsTable,
} from '@/db/schema';
import { generateSafeCsv } from '@/lib/csv';
import { getCurrentAdmin } from '@/lib/session';
import { formatBusinessDate, getBusinessTimezone } from '@/lib/shifts';

const formatTimeInTz = (date: Date | null, timeZone: string): string => {
  if (!date) return '';
  return date.toLocaleString('sv-SE', { timeZone });
};

export async function GET(request: NextRequest) {
  const admin = await getCurrentAdmin();
  if (!admin) {
    return new NextResponse('Unauthorized', { status: 401 });
  }

  const businessTz = getBusinessTimezone();
  const today = formatBusinessDate(new Date(), businessTz);
  const { searchParams } = request.nextUrl;

  const fromDate = searchParams.get('from') || today;
  const toDate = searchParams.get('to') || today;
  const statusFilter = searchParams.get('status') || '';
  const employeeIdParam = searchParams.get('employeeId') || '';
  const departmentFilter = (searchParams.get('department') || '').trim();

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

  if (departmentFilter) {
    conditions.push(eq(employeeTable.department, departmentFilter));
  }

  const rows = await db
    .select({
      shiftDate: employeeShiftsTable.shiftDate,
      employeeCode: employeeTable.employeeCode,
      employeeName: employeeTable.name,
      shiftName: shiftsTable.name,
      scheduledStart: employeeShiftsTable.startAtUTC,
      scheduledEnd: employeeShiftsTable.endAtUTC,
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
    .orderBy(desc(employeeShiftsTable.shiftDate), asc(employeeShiftsTable.startAtUTC));

  await db.insert(auditLogsTable).values({
    actorAdminId: admin.id,
    action: 'EXPORT_CSV',
    targetType: 'attendance_logs',
    targetId: `${fromDate}_${toDate}`,
    metadata: {
      fromDate,
      toDate,
      statusFilter: statusFilter || 'ALL',
      department: departmentFilter || 'ALL',
      rowCount: rows.length,
    },
  });

  const headers = [
    'Shift Date',
    'Employee Code',
    'Employee Name',
    'Shift Name',
    `Scheduled Start (${businessTz})`,
    `Scheduled End (${businessTz})`,
    `Clock In (${businessTz})`,
    `Clock Out (${businessTz})`,
    'Clock In Distance (m)',
    'Clock Out Distance (m)',
    'Status',
    'Punctuality',
    'Late Minutes',
    'Regular Minutes',
    'Raw Overtime Minutes',
    'Approved Overtime Minutes',
    'Overtime Status',
    'Punch Source',
    'Admin Note',
  ];

  const csvRows = rows.map((r) => [
    r.shiftDate,
    r.employeeCode,
    r.employeeName,
    r.shiftName,
    formatTimeInTz(r.scheduledStart, businessTz),
    formatTimeInTz(r.scheduledEnd, businessTz),
    formatTimeInTz(r.clockInAt, businessTz),
    formatTimeInTz(r.clockOutAt, businessTz),
    r.clockInDistanceMeters ?? '',
    r.clockOutDistanceMeters ?? '',
    r.status ?? 'NOT_STARTED',
    r.punctuality ?? '',
    r.lateMinutes ?? 0,
    r.regularMinutes ?? 0,
    r.rawOvertimeMinutes ?? 0,
    r.approvedOvertimeMinutes ?? 0,
    r.overtimeStatus ?? 'NONE',
    r.punchSource ?? '',
    r.adminNote ?? '',
  ]);

  const csv = generateSafeCsv(headers, csvRows);

  return new NextResponse(csv, {
    status: 200,
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="attendance-${fromDate}-to-${toDate}.csv"`,
      'Cache-Control': 'no-store',
    },
  });
}

