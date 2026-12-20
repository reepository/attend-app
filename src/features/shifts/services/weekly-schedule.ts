import moment from 'moment';
import { and, asc, eq, gte, ilike, isNull, lte, or } from 'drizzle-orm';
import { db } from '@/db';
import {
  attendanceLogsTable,
  companyHolidaysTable,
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
  department: string | null;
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
  holidaysByDate: Record<string, string>;
  departments: string[];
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
  department?: string;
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
  const department = params.department?.trim() ?? '';
  const empConds = [eq(employeeTable.isActive, true), isNull(employeeTable.archivedAt)];
  if (department) {
    empConds.push(eq(employeeTable.department, department));
  }
  if (search) {
    const searchCond = or(
      ilike(employeeTable.name, `%${search}%`),
      ilike(employeeTable.employeeCode, `%${search}%`),
      ilike(employeeTable.department, `%${search}%`)
    );
    if (searchCond) empConds.push(searchCond);
  }
  const employeeWhere = and(...empConds);

  const [allActiveDeptsRaw, employeesRaw, shiftRowsRaw, activeTemplatesRaw, holidaysRaw] =
    await Promise.all([
      db
        .selectDistinct({ department: employeeTable.department })
        .from(employeeTable)
        .where(and(eq(employeeTable.isActive, true), isNull(employeeTable.archivedAt))),
      db
        .select({
          id: employeeTable.id,
          name: employeeTable.name,
          employeeCode: employeeTable.employeeCode,
          department: employeeTable.department,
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
    db
      .select({
        date: companyHolidaysTable.date,
        name: companyHolidaysTable.name,
      })
      .from(companyHolidaysTable)
      .where(
        and(
          gte(companyHolidaysTable.date, weekStart),
          lte(companyHolidaysTable.date, weekEnd)
        )
      ),
  ]);

  const holidaysByDate: Record<string, string> = {};
  for (const h of holidaysRaw) {
    holidaysByDate[h.date] = h.name;
  }

  const employeeMap = new Map<number, WeeklyEmployeeRow>();
  for (const emp of employeesRaw) {
    employeeMap.set(emp.id, {
      id: emp.id,
      name: emp.name,
      employeeCode: emp.employeeCode,
      department: emp.department,
      allowOffsite: emp.allowOffsite,
      shiftsByDate: {},
    });
  }

  const departments = allActiveDeptsRaw
    .map((d) => d.department)
    .filter((d): d is string => Boolean(d))
    .sort((a, b) => a.localeCompare(b));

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
    holidaysByDate,
    departments,
    employees: Array.from(employeeMap.values()),
    activeTemplates: activeTemplatesRaw.map((t) => ({
      id: t.id,
      name: t.name,
      hours: `${t.startTime.slice(0, 5)} – ${t.endTime.slice(0, 5)}`,
    })),
  };
}

