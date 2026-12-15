import moment from 'moment';
import { and, asc, eq, gte, ilike, isNull, lte, or } from 'drizzle-orm';
import { db } from '@/db';
import {
  attendanceLogsTable,
  employeeShiftsTable,
  employeeTable,
  shiftsTable,
} from '@/db/schema';
import {
  formatBusinessDate,
  resolveAllowOffsite,
  type ShiftLocationOverride,
} from '@/lib/shifts';

export interface WeeklyShiftItem {
  id: number;
  employeeId: number;
  shiftId: number;
  shiftDate: string;
  shiftName: string;
  shiftHour: string;
  crossesMidnight: boolean;
  allowOvertime: boolean;
  maxOvertimeMinutes: number;
  locationOverride: ShiftLocationOverride | null;
  effectiveAllowOffsite: boolean;
  attendanceStatus: string;
}

export interface WeeklyEmployeeRow {
  id: number;
  name: string;
  employeeCode: string;
  allowOffsite: boolean;
  shiftsByDate: Record<string, WeeklyShiftItem[]>;
}

export interface WeeklyShiftTemplateOption {
  id: number;
  name: string;
  hours: string;
}

export interface WeeklyScheduleResponse {
  weekStart: string;
  weekEnd: string;
  todayStr: string;
  days: string[];
  employees: WeeklyEmployeeRow[];
  activeTemplates: WeeklyShiftTemplateOption[];
}

export function getMondayIsoDate(referenceDate: string): string {
  const m = moment(referenceDate, 'YYYY-MM-DD', true);
  if (!m.isValid()) {
    return moment(formatBusinessDate(), 'YYYY-MM-DD', true)
      .startOf('isoWeek')
      .format('YYYY-MM-DD');
  }
  return m.startOf('isoWeek').format('YYYY-MM-DD');
}

export async function fetchWeeklySchedule(params: {
  weekStart?: string;
  search?: string;
} = {}): Promise<WeeklyScheduleResponse> {
  const todayStr = formatBusinessDate();
  const weekStart = getMondayIsoDate(params.weekStart ?? todayStr);

  const days: string[] = [];
  const cursor = moment(weekStart, 'YYYY-MM-DD', true);
  for (let i = 0; i < 7; i += 1) {
    days.push(cursor.clone().add(i, 'days').format('YYYY-MM-DD'));
  }
  const weekEnd = days[6];

  const search = params.search?.trim() ?? '';
  const employeeWhere = search
    ? and(
        eq(employeeTable.isActive, true),
        isNull(employeeTable.archivedAt),
        or(
          ilike(employeeTable.name, `%${search}%`),
          ilike(employeeTable.employeeCode, `%${search}%`)
        )
      )
    : and(eq(employeeTable.isActive, true), isNull(employeeTable.archivedAt));

  const [employeesRaw, shiftRowsRaw, activeTemplatesRaw] = await Promise.all([
    db
      .select({
        id: employeeTable.id,
        name: employeeTable.name,
        employeeCode: employeeTable.employeeCode,
        allowOffsite: employeeTable.allowOffsite,
      })
      .from(employeeTable)
      .where(employeeWhere)
      .orderBy(asc(employeeTable.name), asc(employeeTable.id)),
    db
      .select({
        id: employeeShiftsTable.id,
        employeeId: employeeShiftsTable.employeeId,
        shiftId: employeeShiftsTable.shiftId,
        shiftDate: employeeShiftsTable.shiftDate,
        allowOvertime: employeeShiftsTable.allowOvertime,
        maxOvertimeMinutes: employeeShiftsTable.maxOvertimeMinutes,
        locationOverride: employeeShiftsTable.locationOverride,
        employeeAllowOffsite: employeeTable.allowOffsite,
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
      .where(
        and(
          gte(employeeShiftsTable.shiftDate, weekStart),
          lte(employeeShiftsTable.shiftDate, weekEnd)
        )
      )
      .orderBy(asc(employeeShiftsTable.shiftDate), asc(employeeShiftsTable.startAtUTC)),
    db
      .select({
        id: shiftsTable.id,
        name: shiftsTable.name,
        startTime: shiftsTable.startTime,
        endTime: shiftsTable.endTime,
      })
      .from(shiftsTable)
      .where(isNull(shiftsTable.archivedAt))
      .orderBy(asc(shiftsTable.name)),
  ]);

  const employeeMap = new Map<number, WeeklyEmployeeRow>();
  for (const emp of employeesRaw) {
    employeeMap.set(emp.id, {
      id: emp.id,
      name: emp.name,
      employeeCode: emp.employeeCode,
      allowOffsite: emp.allowOffsite,
      shiftsByDate: {},
    });
  }

  for (const r of shiftRowsRaw) {
    const empRow = employeeMap.get(r.employeeId);
    if (!empRow) continue;

    const item: WeeklyShiftItem = {
      id: r.id,
      employeeId: r.employeeId,
      shiftId: r.shiftId,
      shiftDate: r.shiftDate,
      shiftName: r.shiftName,
      shiftHour: `${r.startTime.slice(0, 5)} – ${r.endTime.slice(0, 5)}`,
      crossesMidnight: r.crossesMidnight,
      allowOvertime: Boolean(r.allowOvertime),
      maxOvertimeMinutes: r.maxOvertimeMinutes ?? 180,
      locationOverride: r.locationOverride,
      effectiveAllowOffsite: resolveAllowOffsite(r.employeeAllowOffsite, r.locationOverride),
      attendanceStatus: r.attendanceStatus ?? 'NOT_STARTED',
    };

    if (!empRow.shiftsByDate[r.shiftDate]) {
      empRow.shiftsByDate[r.shiftDate] = [];
    }
    empRow.shiftsByDate[r.shiftDate].push(item);
  }

  return {
    weekStart,
    weekEnd,
    todayStr,
    days,
    employees: Array.from(employeeMap.values()),
    activeTemplates: activeTemplatesRaw.map((t) => ({
      id: t.id,
      name: t.name,
      hours: `${t.startTime.slice(0, 5)} – ${t.endTime.slice(0, 5)}`,
    })),
  };
}

