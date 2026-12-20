import moment from 'moment';
import { and, asc, eq, gte, lte } from 'drizzle-orm';
import { db } from '@/db';
import {
  attendanceLogsTable,
  companyHolidaysTable,
  employeeShiftsTable,
  employeeTable,
} from '@/db/schema';
import {
  formatBusinessDate,
  getBusinessTimezone,
  resolveAllowOffsite,
} from '@/lib/shifts';

export type PayrollSortKey =
  | 'employeeName'
  | 'presentDays'
  | 'absentDays'
  | 'totalLateMinutes'
  | 'totalRegularMinutes'
  | 'totalApprovedOvertimeMinutes';

export interface PayrollEmployeeRow {
  employeeId: number;
  employeeCode: string;
  employeeName: string;
  department: string | null;
  scheduledDays: number;
  presentDays: number;
  excusedDays: number;
  missingClockOutDays: number;
  absentDays: number;
  lateCount: number;
  totalLateMinutes: number;
  totalRegularMinutes: number;
  totalApprovedOvertimeMinutes: number;
  pendingOvertimeMinutes: number;
  officeDays: number;
  wfhDays: number;
  flaggedSpoofCount: number;
}

export interface MonthlyPayrollResponse {
  month: string;
  monthLabel: string;
  startDate: string;
  endDate: string;
  departments: string[];
  rows: PayrollEmployeeRow[];
  stats: {
    employeesScheduled: number;
    totalRegularMinutes: number;
    totalApprovedOvertimeMinutes: number;
    totalLateCount: number;
    totalAbsentDays: number;
  };
}

export function normalizeMonthParam(raw?: string | null): string {
  if (raw && /^\d{4}-\d{2}$/.test(raw)) {
    const m = moment(`${raw}-01`, 'YYYY-MM-DD', true);
    if (m.isValid()) return m.format('YYYY-MM');
  }
  const todayStr = formatBusinessDate(new Date(), getBusinessTimezone());
  return todayStr.slice(0, 7);
}

export async function fetchMonthlyPayrollSummary(params: {
  month?: string | null;
  search?: string;
  department?: string;
  sortBy?: PayrollSortKey;
  sortDir?: 'asc' | 'desc';
} = {}): Promise<MonthlyPayrollResponse> {
  const businessTz = getBusinessTimezone();
  const todayStr = formatBusinessDate(new Date(), businessTz);
  const month = normalizeMonthParam(params.month);
  const monthStart = moment(`${month}-01`, 'YYYY-MM-DD', true);
  const startDate = monthStart.format('YYYY-MM-DD');
  const endDate = monthStart.clone().endOf('month').format('YYYY-MM-DD');
  const monthLabel = monthStart.format('MMMM YYYY');

  const [activeEmployees, shiftRows, holidaysRaw] = await Promise.all([
    db
      .select({
        id: employeeTable.id,
        employeeCode: employeeTable.employeeCode,
        name: employeeTable.name,
        department: employeeTable.department,
        allowOffsite: employeeTable.allowOffsite,
      })
      .from(employeeTable)
      .where(eq(employeeTable.isActive, true))
      .orderBy(asc(employeeTable.name)),
    db
      .select({
        employeeId: employeeTable.id,
        employeeCode: employeeTable.employeeCode,
        employeeName: employeeTable.name,
        employeeDepartment: employeeTable.department,
        employeeAllowOffsite: employeeTable.allowOffsite,
        shiftDate: employeeShiftsTable.shiftDate,
        locationOverride: employeeShiftsTable.locationOverride,
        logId: attendanceLogsTable.id,
        status: attendanceLogsTable.status,
        punctuality: attendanceLogsTable.punctuality,
        lateMinutes: attendanceLogsTable.lateMinutes,
        regularMinutes: attendanceLogsTable.regularMinutes,
        rawOvertimeMinutes: attendanceLogsTable.rawOvertimeMinutes,
        approvedOvertimeMinutes: attendanceLogsTable.approvedOvertimeMinutes,
        overtimeStatus: attendanceLogsTable.overtimeStatus,
        spoofReviewStatus: attendanceLogsTable.spoofReviewStatus,
      })
      .from(employeeShiftsTable)
      .innerJoin(employeeTable, eq(employeeShiftsTable.employeeId, employeeTable.id))
      .leftJoin(
        attendanceLogsTable,
        eq(attendanceLogsTable.employeeShiftId, employeeShiftsTable.id)
      )
      .where(
        and(
          gte(employeeShiftsTable.shiftDate, startDate),
          lte(employeeShiftsTable.shiftDate, endDate)
        )
      ),
    db
      .select({ date: companyHolidaysTable.date })
      .from(companyHolidaysTable)
      .where(
        and(
          gte(companyHolidaysTable.date, startDate),
          lte(companyHolidaysTable.date, endDate)
        )
      ),
  ]);

  const holidayDates = new Set(holidaysRaw.map((h) => h.date));

  const map = new Map<number, PayrollEmployeeRow>();

  const ensureRow = (
    id: number,
    code: string,
    name: string,
    department: string | null
  ): PayrollEmployeeRow => {
    let existing = map.get(id);
    if (!existing) {
      existing = {
        employeeId: id,
        employeeCode: code,
        employeeName: name,
        department,
        scheduledDays: 0,
        presentDays: 0,
        excusedDays: 0,
        missingClockOutDays: 0,
        absentDays: 0,
        lateCount: 0,
        totalLateMinutes: 0,
        totalRegularMinutes: 0,
        totalApprovedOvertimeMinutes: 0,
        pendingOvertimeMinutes: 0,
        officeDays: 0,
        wfhDays: 0,
        flaggedSpoofCount: 0,
      };
      map.set(id, existing);
    }
    return existing;
  };

  for (const emp of activeEmployees) {
    ensureRow(emp.id, emp.employeeCode, emp.name, emp.department);
  }

  for (const r of shiftRows) {
    const row = ensureRow(r.employeeId, r.employeeCode, r.employeeName, r.employeeDepartment);
    row.scheduledDays += 1;

    const isWfh = resolveAllowOffsite(r.employeeAllowOffsite, r.locationOverride);
    if (isWfh) row.wfhDays += 1;
    else row.officeDays += 1;

    if (!r.logId) {
      if (r.shiftDate < todayStr && !holidayDates.has(r.shiftDate)) {
        row.absentDays += 1;
      }
      continue;
    }

    if (r.status === 'CLOCKED_OUT' || r.status === 'CLOCKED_IN') {
      row.presentDays += 1;
    } else if (r.status === 'EXCUSED') {
      row.excusedDays += 1;
    } else if (r.status === 'MISSING_CLOCK_OUT') {
      row.missingClockOutDays += 1;
    }

    if (r.punctuality === 'LATE' && (r.lateMinutes ?? 0) > 0) {
      row.lateCount += 1;
      row.totalLateMinutes += r.lateMinutes ?? 0;
    }

    row.totalRegularMinutes += r.regularMinutes ?? 0;

    if (r.overtimeStatus === 'APPROVED') {
      row.totalApprovedOvertimeMinutes += r.approvedOvertimeMinutes ?? 0;
    } else if (r.overtimeStatus === 'PENDING') {
      row.pendingOvertimeMinutes += r.rawOvertimeMinutes ?? 0;
    }

    if (r.spoofReviewStatus === 'FLAGGED') {
      row.flaggedSpoofCount += 1;
    }
  }

  const allRows = Array.from(map.values());
  const departments = Array.from(
    new Set(allRows.map((r) => r.department).filter((d): d is string => Boolean(d)))
  ).sort((a, b) => a.localeCompare(b));

  const departmentFilter = (params.department ?? '').trim();
  const deptFiltered = departmentFilter
    ? allRows.filter((r) => r.department === departmentFilter)
    : allRows;

  const stats = {
    employeesScheduled: deptFiltered.filter((r) => r.scheduledDays > 0).length,
    totalRegularMinutes: deptFiltered.reduce((s, r) => s + r.totalRegularMinutes, 0),
    totalApprovedOvertimeMinutes: deptFiltered.reduce(
      (s, r) => s + r.totalApprovedOvertimeMinutes,
      0
    ),
    totalLateCount: deptFiltered.reduce((s, r) => s + r.lateCount, 0),
    totalAbsentDays: deptFiltered.reduce((s, r) => s + r.absentDays, 0),
  };

  const search = (params.search ?? '').trim().toLowerCase();
  const filtered = search
    ? deptFiltered.filter(
        (r) =>
          r.employeeName.toLowerCase().includes(search) ||
          r.employeeCode.toLowerCase().includes(search) ||
          (r.department ?? '').toLowerCase().includes(search)
      )
    : deptFiltered;

  const sortBy = params.sortBy ?? 'employeeName';
  const dir = params.sortDir === 'desc' ? -1 : 1;

  filtered.sort((a, b) => {
    if (sortBy === 'employeeName') {
      return a.employeeName.localeCompare(b.employeeName) * dir;
    }
    return (a[sortBy] - b[sortBy]) * dir;
  });

  return {
    month,
    monthLabel,
    startDate,
    endDate,
    departments,
    rows: filtered,
    stats,
  };
}

