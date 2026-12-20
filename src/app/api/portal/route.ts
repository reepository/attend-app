import { NextResponse, type NextRequest } from 'next/server';
import moment from 'moment';
import { and, asc, desc, eq, gte, lte } from 'drizzle-orm';
import { db } from '@/db';
import {
  attendanceLogsTable,
  employeeRequestsTable,
  employeeShiftsTable,
  employeeTable,
  shiftsTable,
} from '@/db/schema';
import {
  formatBusinessDate,
  getBusinessTimezone,
  resolveAllowOffsite,
  type ShiftLocationOverride,
} from '@/lib/shifts';

export interface PortalUpcomingShift {
  id: number;
  shiftDate: string;
  shiftName: string;
  shiftHour: string;
  crossesMidnight: boolean;
  locationOverride: ShiftLocationOverride | null;
  effectiveAllowOffsite: boolean;
  attendanceStatus: string;
}

export interface PortalHistoryRow {
  id: number;
  shiftDate: string;
  shiftName: string;
  clockInFormatted: string;
  clockOutFormatted: string;
  status: string;
  punctuality: string;
  lateMinutes: number;
  rawOvertimeMinutes: number;
  overtimeStatus: string | null;
}

export interface PortalRequestRow {
  id: number;
  type: 'WFH' | 'LEAVE' | 'SICK';
  startDate: string;
  endDate: string;
  reason: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  reviewNote: string | null;
  createdAtIso: string | null;
}

export interface EmployeePortalApiResponse {
  todayStr: string;
  upcomingShifts: PortalUpcomingShift[];
  recentHistory: PortalHistoryRow[];
  requests: PortalRequestRow[];
}

export async function GET(request: NextRequest) {
  const token = request.nextUrl.searchParams.get('token') ?? '';
  if (!token) {
    return NextResponse.json({ error: 'Token required.' }, { status: 401 });
  }

  const [employee] = await db
    .select({
      id: employeeTable.id,
      allowOffsite: employeeTable.allowOffsite,
      isActive: employeeTable.isActive,
    })
    .from(employeeTable)
    .where(eq(employeeTable.personalToken, token))
    .limit(1);

  if (!employee || !employee.isActive) {
    return NextResponse.json(
      { error: 'Invalid or deactivated personal check-in link.' },
      { status: 401 }
    );
  }

  const businessTz = getBusinessTimezone();
  const todayStr = formatBusinessDate(new Date(), businessTz);
  const next14Str = moment(todayStr, 'YYYY-MM-DD', true).add(14, 'days').format('YYYY-MM-DD');
  const past14Str = moment(todayStr, 'YYYY-MM-DD', true).subtract(14, 'days').format('YYYY-MM-DD');

  const [upcomingRaw, historyRaw, requestsRaw] = await Promise.all([
    db
      .select({
        id: employeeShiftsTable.id,
        shiftDate: employeeShiftsTable.shiftDate,
        locationOverride: employeeShiftsTable.locationOverride,
        shiftName: shiftsTable.name,
        startTime: shiftsTable.startTime,
        endTime: shiftsTable.endTime,
        crossesMidnight: shiftsTable.crossesMidnight,
        attendanceStatus: attendanceLogsTable.status,
      })
      .from(employeeShiftsTable)
      .innerJoin(shiftsTable, eq(employeeShiftsTable.shiftId, shiftsTable.id))
      .leftJoin(
        attendanceLogsTable,
        eq(attendanceLogsTable.employeeShiftId, employeeShiftsTable.id)
      )
      .where(
        and(
          eq(employeeShiftsTable.employeeId, employee.id),
          gte(employeeShiftsTable.shiftDate, todayStr),
          lte(employeeShiftsTable.shiftDate, next14Str)
        )
      )
      .orderBy(asc(employeeShiftsTable.shiftDate), asc(employeeShiftsTable.startAtUTC)),
    db
      .select({
        id: attendanceLogsTable.id,
        shiftDate: employeeShiftsTable.shiftDate,
        shiftName: shiftsTable.name,
        clockInAt: attendanceLogsTable.clockInAt,
        clockOutAt: attendanceLogsTable.clockOutAt,
        status: attendanceLogsTable.status,
        punctuality: attendanceLogsTable.punctuality,
        lateMinutes: attendanceLogsTable.lateMinutes,
        rawOvertimeMinutes: attendanceLogsTable.rawOvertimeMinutes,
        overtimeStatus: attendanceLogsTable.overtimeStatus,
      })
      .from(attendanceLogsTable)
      .innerJoin(
        employeeShiftsTable,
        eq(attendanceLogsTable.employeeShiftId, employeeShiftsTable.id)
      )
      .innerJoin(shiftsTable, eq(employeeShiftsTable.shiftId, shiftsTable.id))
      .where(
        and(
          eq(attendanceLogsTable.employeeId, employee.id),
          gte(employeeShiftsTable.shiftDate, past14Str),
          lte(employeeShiftsTable.shiftDate, todayStr)
        )
      )
      .orderBy(desc(employeeShiftsTable.shiftDate), desc(attendanceLogsTable.id))
      .limit(20),
    db
      .select()
      .from(employeeRequestsTable)
      .where(eq(employeeRequestsTable.employeeId, employee.id))
      .orderBy(desc(employeeRequestsTable.createdAt), desc(employeeRequestsTable.id))
      .limit(30),
  ]);

  const formatTime = (date: Date | null): string => {
    if (!date) return '—';
    return date.toLocaleTimeString('en-GB', {
      timeZone: businessTz,
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  const payload: EmployeePortalApiResponse = {
    todayStr,
    upcomingShifts: upcomingRaw.map((r) => ({
      id: r.id,
      shiftDate: r.shiftDate,
      shiftName: r.shiftName,
      shiftHour: `${r.startTime.slice(0, 5)} – ${r.endTime.slice(0, 5)}`,
      crossesMidnight: r.crossesMidnight,
      locationOverride: r.locationOverride,
      effectiveAllowOffsite: resolveAllowOffsite(employee.allowOffsite, r.locationOverride),
      attendanceStatus: r.attendanceStatus ?? 'NOT_STARTED',
    })),
    recentHistory: historyRaw.map((r) => ({
      id: r.id,
      shiftDate: r.shiftDate,
      shiftName: r.shiftName,
      clockInFormatted: formatTime(r.clockInAt),
      clockOutFormatted: formatTime(r.clockOutAt),
      status: r.status,
      punctuality: r.punctuality,
      lateMinutes: r.lateMinutes ?? 0,
      rawOvertimeMinutes: r.rawOvertimeMinutes ?? 0,
      overtimeStatus: r.overtimeStatus,
    })),
    requests: requestsRaw.map((r) => ({
      id: r.id,
      type: r.type,
      startDate: r.startDate,
      endDate: r.endDate,
      reason: r.reason,
      status: r.status,
      reviewNote: r.reviewNote,
      createdAtIso: r.createdAt ? r.createdAt.toISOString() : null,
    })),
  };

  return NextResponse.json(payload, {
    headers: { 'Cache-Control': 'no-store' },
  });
}

