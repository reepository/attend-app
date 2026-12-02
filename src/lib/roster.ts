import { and, asc, count, desc, eq, ilike, or, type SQL } from 'drizzle-orm';
import { db } from '@/db';
import {
  attendanceLogsTable,
  employeeShiftsTable,
  employeeTable,
  shiftsTable,
} from '@/db/schema';
import { formatBusinessDate, getBusinessTimezone } from '@/lib/shifts';

export type RosterSortKey =
  | 'employeeName'
  | 'employeeCode'
  | 'shiftName'
  | 'startTime'
  | 'status'
  | 'punctuality'
  | 'clockInAt';

export interface RosterQueryParams {
  page?: number;
  pageSize?: number;
  sortBy?: RosterSortKey;
  sortDir?: 'asc' | 'desc';
  search?: string;
}

export interface RosterRow {
  assignmentId: number;
  employeeName: string;
  employeeCode: string;
  shiftName: string;
  shiftHour: string;
  status: string;
  punctuality: string | null;
  lateMinutes: number;
  clockInTime: string;
  clockOutTime: string;
}

export interface RosterResponse {
  rows: RosterRow[];
  totalCount: number;
  page: number;
  pageSize: number;
  totalPages: number;
  todayStr: string;
  businessTz: string;
}

const getOrderColumn = (sortBy: RosterSortKey) => {
  switch (sortBy) {
    case 'employeeName':
      return employeeTable.name;
    case 'employeeCode':
      return employeeTable.employeeCode;
    case 'shiftName':
      return shiftsTable.name;
    case 'startTime':
      return shiftsTable.startTime;
    case 'status':
      return attendanceLogsTable.status;
    case 'punctuality':
      return attendanceLogsTable.punctuality;
    case 'clockInAt':
      return attendanceLogsTable.clockInAt;
    default:
      return employeeShiftsTable.startAtUTC;
  }
};

export const fetchTodayRoster = async (
  params: RosterQueryParams = {}
): Promise<RosterResponse> => {
  const businessTz = getBusinessTimezone();
  const todayStr = formatBusinessDate(new Date(), businessTz);

  const page = Math.max(1, params.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, params.pageSize ?? 10));
  const sortBy: RosterSortKey = params.sortBy ?? 'startTime';
  const sortDir = params.sortDir === 'desc' ? 'desc' : 'asc';
  const search = params.search?.trim() ?? '';

  const conditions: SQL[] = [eq(employeeShiftsTable.shiftDate, todayStr)];

  if (search) {
    const pattern = `%${search}%`;
    const searchCondition = or(
      ilike(employeeTable.name, pattern),
      ilike(employeeTable.employeeCode, pattern)
    );
    if (searchCondition) {
      conditions.push(searchCondition);
    }
  }

  const whereClause = and(...conditions);
  const orderExpr =
    sortDir === 'desc'
      ? desc(getOrderColumn(sortBy))
      : asc(getOrderColumn(sortBy));

  const [{ value: totalCount }] = await db
    .select({ value: count() })
    .from(employeeShiftsTable)
    .innerJoin(employeeTable, eq(employeeShiftsTable.employeeId, employeeTable.id))
    .innerJoin(shiftsTable, eq(employeeShiftsTable.shiftId, shiftsTable.id))
    .leftJoin(
      attendanceLogsTable,
      eq(attendanceLogsTable.employeeShiftId, employeeShiftsTable.id)
    )
    .where(whereClause);

  const rawRows = await db
    .select({
      assignmentId: employeeShiftsTable.id,
      employeeName: employeeTable.name,
      employeeCode: employeeTable.employeeCode,
      shiftName: shiftsTable.name,
      startTime: shiftsTable.startTime,
      endTime: shiftsTable.endTime,
      status: attendanceLogsTable.status,
      punctuality: attendanceLogsTable.punctuality,
      lateMinutes: attendanceLogsTable.lateMinutes,
      clockInAt: attendanceLogsTable.clockInAt,
      clockOutAt: attendanceLogsTable.clockOutAt,
    })
    .from(employeeShiftsTable)
    .innerJoin(employeeTable, eq(employeeShiftsTable.employeeId, employeeTable.id))
    .innerJoin(shiftsTable, eq(employeeShiftsTable.shiftId, shiftsTable.id))
    .leftJoin(
      attendanceLogsTable,
      eq(attendanceLogsTable.employeeShiftId, employeeShiftsTable.id)
    )
    .where(whereClause)
    .orderBy(orderExpr, asc(employeeShiftsTable.id))
    .limit(pageSize)
    .offset((page - 1) * pageSize);

  const formatTime = (date: Date | null): string => {
    if (!date) return '—';
    return date.toLocaleTimeString('en-GB', {
      timeZone: businessTz,
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  const rows: RosterRow[] = rawRows.map((r) => ({
    assignmentId: r.assignmentId,
    employeeName: r.employeeName,
    employeeCode: r.employeeCode,
    shiftName: r.shiftName,
    shiftHour: `${r.startTime.slice(0, 5)} – ${r.endTime.slice(0, 5)}`,
    status: r.status ?? 'NOT_STARTED',
    punctuality: r.punctuality,
    lateMinutes: r.lateMinutes ?? 0,
    clockInTime: formatTime(r.clockInAt),
    clockOutTime: formatTime(r.clockOutAt),
  }));

  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));

  return {
    rows,
    totalCount,
    page,
    pageSize,
    totalPages,
    todayStr,
    businessTz,
  };
};

