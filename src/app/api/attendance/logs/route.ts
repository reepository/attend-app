import { NextResponse, type NextRequest } from 'next/server';
import { and, asc, count, desc, eq, gte, ilike, lte, or, type SQL } from 'drizzle-orm';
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

export type AttendanceLogSortKey =
  | 'shiftDate'
  | 'employeeName'
  | 'shiftName'
  | 'clockInAt'
  | 'status'
  | 'rawOvertimeMinutes';

export interface AttendanceLogsApiResponse {
  rows: AttendanceLogViewRow[];
  employees: { id: number; name: string; employeeCode: string }[];
  departments: string[];
  businessTz: string;
  todayStr: string;
  fromDate: string;
  toDate: string;
  page: number;
  pageSize: number;
  totalCount: number;
  totalPages: number;
  stats: {
    totalCount: number;
    completedCount: number;
    missingClockOutCount: number;
    pendingOvertimeCount: number;
  };
}

const VALID_SORT_KEYS: readonly AttendanceLogSortKey[] = [
  'shiftDate',
  'employeeName',
  'shiftName',
  'clockInAt',
  'status',
  'rawOvertimeMinutes',
];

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
  const departmentFilter = (searchParams.get('department') ?? '').trim();
  const search = (searchParams.get('search') ?? '').trim();

  const rawPage = Number(searchParams.get('page') ?? '1');
  const rawPageSize = Number(searchParams.get('pageSize') ?? '10');
  const rawSortBy = searchParams.get('sortBy') ?? 'shiftDate';
  const sortDir = searchParams.get('sortDir') === 'asc' ? 'asc' : 'desc';

  const page = Number.isInteger(rawPage) && rawPage >= 1 ? rawPage : 1;
  const pageSize =
    Number.isInteger(rawPageSize) && rawPageSize >= 1 && rawPageSize <= 100 ? rawPageSize : 10;
  const sortBy: AttendanceLogSortKey = VALID_SORT_KEYS.includes(rawSortBy as AttendanceLogSortKey)
    ? (rawSortBy as AttendanceLogSortKey)
    : 'shiftDate';

  const baseConditions: SQL[] = [
    gte(employeeShiftsTable.shiftDate, fromDate),
    lte(employeeShiftsTable.shiftDate, toDate),
  ];

  if (
    statusFilter === 'CLOCKED_IN' ||
    statusFilter === 'CLOCKED_OUT' ||
    statusFilter === 'MISSING_CLOCK_OUT' ||
    statusFilter === 'EXCUSED'
  ) {
    baseConditions.push(eq(attendanceLogsTable.status, statusFilter));
  } else if (statusFilter === 'FLAGGED_SPOOF') {
    baseConditions.push(eq(attendanceLogsTable.spoofReviewStatus, 'FLAGGED'));
  }

  const empId = Number(employeeIdParam);
  if (employeeIdParam && Number.isInteger(empId) && empId > 0) {
    baseConditions.push(eq(employeeTable.id, empId));
  }

  if (departmentFilter) {
    baseConditions.push(eq(employeeTable.department, departmentFilter));
  }

  const filterConditions: SQL[] = [...baseConditions];
  if (search) {
    const pattern = `%${search}%`;
    const searchCond = or(
      ilike(employeeTable.name, pattern),
      ilike(employeeTable.employeeCode, pattern),
      ilike(shiftsTable.name, pattern),
      ilike(attendanceLogsTable.adminNote, pattern)
    );
    if (searchCond) filterConditions.push(searchCond);
  }

  const sortCol =
    sortBy === 'employeeName'
      ? employeeTable.name
      : sortBy === 'shiftName'
        ? shiftsTable.name
        : sortBy === 'clockInAt'
          ? attendanceLogsTable.clockInAt
          : sortBy === 'status'
            ? attendanceLogsTable.status
            : sortBy === 'rawOvertimeMinutes'
              ? attendanceLogsTable.rawOvertimeMinutes
              : employeeShiftsTable.shiftDate;

  const orderByClause = sortDir === 'asc' ? asc(sortCol) : desc(sortCol);

  const [employees, departmentsRaw, statsRows, [{ value: filteredCount }], rawLogs] =
    await Promise.all([
      db
        .select({
          id: employeeTable.id,
          name: employeeTable.name,
          employeeCode: employeeTable.employeeCode,
        })
        .from(employeeTable)
        .orderBy(asc(employeeTable.name)),
      db.selectDistinct({ department: employeeTable.department }).from(employeeTable),
    db
      .select({
        status: attendanceLogsTable.status,
        overtimeStatus: attendanceLogsTable.overtimeStatus,
      })
      .from(employeeShiftsTable)
      .innerJoin(employeeTable, eq(employeeShiftsTable.employeeId, employeeTable.id))
      .leftJoin(
        attendanceLogsTable,
        eq(attendanceLogsTable.employeeShiftId, employeeShiftsTable.id)
      )
      .where(and(...baseConditions)),
    db
      .select({ value: count() })
      .from(employeeShiftsTable)
      .innerJoin(employeeTable, eq(employeeShiftsTable.employeeId, employeeTable.id))
      .innerJoin(shiftsTable, eq(employeeShiftsTable.shiftId, shiftsTable.id))
      .leftJoin(
        attendanceLogsTable,
        eq(attendanceLogsTable.employeeShiftId, employeeShiftsTable.id)
      )
      .where(and(...filterConditions)),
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
        matchConfidence: attendanceLogsTable.matchConfidence,
        clockInAntispoofScore: attendanceLogsTable.clockInAntispoofScore,
        clockInLivenessScore: attendanceLogsTable.clockInLivenessScore,
        clockOutAntispoofScore: attendanceLogsTable.clockOutAntispoofScore,
        clockOutLivenessScore: attendanceLogsTable.clockOutLivenessScore,
        spoofReviewStatus: attendanceLogsTable.spoofReviewStatus,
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
      .where(and(...filterConditions))
      .orderBy(orderByClause, asc(employeeShiftsTable.startAtUTC))
      .limit(pageSize)
      .offset((page - 1) * pageSize),
  ]);

  const formatTime = (date: Date | null): string => {
    if (!date) return '—';
    return date.toLocaleTimeString('en-GB', {
      timeZone: businessTz,
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  const rows: AttendanceLogViewRow[] = rawLogs.map((r) => ({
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
    matchConfidence: r.matchConfidence,
    clockInAntispoofScore: r.clockInAntispoofScore,
    clockInLivenessScore: r.clockInLivenessScore,
    clockOutAntispoofScore: r.clockOutAntispoofScore,
    clockOutLivenessScore: r.clockOutLivenessScore,
    spoofReviewStatus: r.spoofReviewStatus,
    punchSource: r.punchSource,
    adminNote: r.adminNote,
  }));

  const completedCount = statsRows.filter((l) => l.status === 'CLOCKED_OUT').length;
  const missingClockOutCount = statsRows.filter((l) => l.status === 'MISSING_CLOCK_OUT').length;
  const pendingOvertimeCount = statsRows.filter((l) => l.overtimeStatus === 'PENDING').length;
  const totalPages = Math.max(1, Math.ceil(filteredCount / pageSize));

  const departments = departmentsRaw
    .map((d) => d.department)
    .filter((d): d is string => Boolean(d))
    .sort((a, b) => a.localeCompare(b));

  const payload: AttendanceLogsApiResponse = {
    rows,
    employees,
    departments,
    businessTz,
    todayStr,
    fromDate,
    toDate,
    page,
    pageSize,
    totalCount: filteredCount,
    totalPages,
    stats: {
      totalCount: statsRows.length,
      completedCount,
      missingClockOutCount,
      pendingOvertimeCount,
    },
  };

  return NextResponse.json(payload, {
    headers: { 'Cache-Control': 'no-store' },
  });
}
