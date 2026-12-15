import { and, asc, count, desc, eq, ilike, or, type SQL } from 'drizzle-orm';
import { db } from '@/db';
import {
  attendanceLogsTable,
  employeeShiftsTable,
  employeeTable,
  shiftsTable,
} from '@/db/schema';
import { resolveAllowOffsite, type ShiftLocationOverride } from '@/lib/shifts';

export type AssignedShiftSortKey =
  | 'shiftDate'
  | 'employeeName'
  | 'employeeCode'
  | 'shiftName'
  | 'startTime'
  | 'allowOvertime'
  | 'attendanceStatus';

export interface AssignedShiftRow {
  id: number;
  shiftDate: string;
  employeeName: string;
  employeeCode: string;
  shiftName: string;
  shiftHour: string;
  crossesMidnight: boolean;
  allowOvertime: boolean;
  maxOvertimeMinutes: number;
  locationOverride: ShiftLocationOverride | null;
  effectiveAllowOffsite: boolean;
  attendanceStatus: string;
}

export interface AssignedShiftsResponse {
  rows: AssignedShiftRow[];
  totalCount: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

const getAssignedOrderColumn = (sortBy: AssignedShiftSortKey) => {
  switch (sortBy) {
    case 'employeeName':
      return employeeTable.name;
    case 'employeeCode':
      return employeeTable.employeeCode;
    case 'shiftName':
      return shiftsTable.name;
    case 'startTime':
      return shiftsTable.startTime;
    case 'allowOvertime':
      return employeeShiftsTable.allowOvertime;
    case 'attendanceStatus':
      return attendanceLogsTable.status;
    case 'shiftDate':
    default:
      return employeeShiftsTable.shiftDate;
  }
};

export const fetchAssignedShifts = async (params: {
  page?: number;
  pageSize?: number;
  sortBy?: AssignedShiftSortKey;
  sortDir?: 'asc' | 'desc';
  search?: string;
} = {}): Promise<AssignedShiftsResponse> => {
  const page = Math.max(1, params.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, params.pageSize ?? 10));
  const sortBy: AssignedShiftSortKey = params.sortBy ?? 'shiftDate';
  const sortDir = params.sortDir === 'asc' ? 'asc' : 'desc';
  const search = params.search?.trim() ?? '';

  const conditions: SQL[] = [];
  if (search) {
    const pattern = `%${search}%`;
    const searchCond = or(
      ilike(employeeTable.name, pattern),
      ilike(employeeTable.employeeCode, pattern),
      ilike(shiftsTable.name, pattern),
      ilike(employeeShiftsTable.shiftDate, pattern)
    );
    if (searchCond) conditions.push(searchCond);
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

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

  const orderExpr =
    sortDir === 'desc'
      ? desc(getAssignedOrderColumn(sortBy))
      : asc(getAssignedOrderColumn(sortBy));

  const rawRows = await db
    .select({
      id: employeeShiftsTable.id,
      shiftDate: employeeShiftsTable.shiftDate,
      allowOvertime: employeeShiftsTable.allowOvertime,
      maxOvertimeMinutes: employeeShiftsTable.maxOvertimeMinutes,
      locationOverride: employeeShiftsTable.locationOverride,
      employeeAllowOffsite: employeeTable.allowOffsite,
      employeeName: employeeTable.name,
      employeeCode: employeeTable.employeeCode,
      shiftName: shiftsTable.name,
      startTime: shiftsTable.startTime,
      endTime: shiftsTable.endTime,
      crossesMidnight: shiftsTable.crossesMidnight,
      attendanceStatus: attendanceLogsTable.status,
    })
    .from(employeeShiftsTable)
    .innerJoin(employeeTable, eq(employeeShiftsTable.employeeId, employeeTable.id))
    .innerJoin(shiftsTable, eq(employeeShiftsTable.shiftId, shiftsTable.id))
    .leftJoin(
      attendanceLogsTable,
      eq(attendanceLogsTable.employeeShiftId, employeeShiftsTable.id)
    )
    .where(whereClause)
    .orderBy(orderExpr, asc(employeeShiftsTable.startAtUTC))
    .limit(pageSize)
    .offset((page - 1) * pageSize);

  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));

  return {
    rows: rawRows.map((r) => ({
      id: r.id,
      shiftDate: r.shiftDate,
      employeeName: r.employeeName,
      employeeCode: r.employeeCode,
      shiftName: r.shiftName,
      shiftHour: `${r.startTime.slice(0, 5)} – ${r.endTime.slice(0, 5)}`,
      crossesMidnight: r.crossesMidnight,
      allowOvertime: Boolean(r.allowOvertime),
      maxOvertimeMinutes: r.maxOvertimeMinutes ?? 180,
      locationOverride: r.locationOverride,
      effectiveAllowOffsite: resolveAllowOffsite(r.employeeAllowOffsite, r.locationOverride),
      attendanceStatus: r.attendanceStatus ?? 'NOT_STARTED',
    })),
    totalCount,
    page,
    pageSize,
    totalPages,
  };
};

export type ShiftTemplateSortKey =
  | 'id'
  | 'name'
  | 'startTime'
  | 'graceLateMinutes'
  | 'archivedAt';

export interface ShiftTemplateRow {
  id: number;
  name: string;
  startTime: string;
  endTime: string;
  hours: string;
  crossesMidnight: boolean;
  graceLateMinutes: number;
  isArchived: boolean;
}

export interface ShiftTemplatesResponse {
  rows: ShiftTemplateRow[];
  totalCount: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

const getTemplateOrderColumn = (sortBy: ShiftTemplateSortKey) => {
  switch (sortBy) {
    case 'name':
      return shiftsTable.name;
    case 'startTime':
      return shiftsTable.startTime;
    case 'graceLateMinutes':
      return shiftsTable.graceLateMinutes;
    case 'archivedAt':
      return shiftsTable.archivedAt;
    case 'id':
    default:
      return shiftsTable.id;
  }
};

export const fetchShiftTemplates = async (params: {
  page?: number;
  pageSize?: number;
  sortBy?: ShiftTemplateSortKey;
  sortDir?: 'asc' | 'desc';
  search?: string;
} = {}): Promise<ShiftTemplatesResponse> => {
  const page = Math.max(1, params.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, params.pageSize ?? 10));
  const sortBy: ShiftTemplateSortKey = params.sortBy ?? 'id';
  const sortDir = params.sortDir === 'desc' ? 'desc' : 'asc';
  const search = params.search?.trim() ?? '';

  const whereClause = search ? ilike(shiftsTable.name, `%${search}%`) : undefined;

  const [{ value: totalCount }] = await db
    .select({ value: count() })
    .from(shiftsTable)
    .where(whereClause);

  const orderExpr =
    sortDir === 'desc'
      ? desc(getTemplateOrderColumn(sortBy))
      : asc(getTemplateOrderColumn(sortBy));

  const rawRows = await db
    .select()
    .from(shiftsTable)
    .where(whereClause)
    .orderBy(orderExpr, asc(shiftsTable.id))
    .limit(pageSize)
    .offset((page - 1) * pageSize);

  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));

  return {
    rows: rawRows.map((r) => ({
      id: r.id,
      name: r.name,
      startTime: r.startTime.slice(0, 5),
      endTime: r.endTime.slice(0, 5),
      hours: `${r.startTime.slice(0, 5)} – ${r.endTime.slice(0, 5)}`,
      crossesMidnight: r.crossesMidnight,
      graceLateMinutes: r.graceLateMinutes,
      isArchived: Boolean(r.archivedAt),
    })),
    totalCount,
    page,
    pageSize,
    totalPages,
  };
};

