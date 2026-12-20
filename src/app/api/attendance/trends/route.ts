import { NextResponse, type NextRequest } from 'next/server';
import moment from 'moment';
import { and, eq, gte, lte } from 'drizzle-orm';
import { db } from '@/db';
import {
  attendanceLogsTable,
  companyHolidaysTable,
  employeeShiftsTable,
} from '@/db/schema';
import { getCurrentAdmin } from '@/lib/session';
import { formatBusinessDate, getBusinessTimezone } from '@/lib/shifts';

export interface AttendanceTrendPoint {
  date: string;
  label: string;
  onTime: number;
  late: number;
  excused: number;
  absent: number;
  scheduled: number;
}

export interface AttendanceTrendsResponse {
  days: number;
  startDate: string;
  endDate: string;
  points: AttendanceTrendPoint[];
  summary: {
    attendanceRatePct: number;
    totalScheduled: number;
    totalPresent: number;
    totalLate: number;
    totalAbsent: number;
  };
}

export async function GET(request: NextRequest) {
  const admin = await getCurrentAdmin();
  if (!admin) {
    return NextResponse.json({ error: 'Admin session required.' }, { status: 401 });
  }

  const rawDays = Number(request.nextUrl.searchParams.get('days') ?? '14');
  const days = rawDays === 7 || rawDays === 30 ? rawDays : 14;

  const businessTz = getBusinessTimezone();
  const todayStr = formatBusinessDate(new Date(), businessTz);
  const endMoment = moment(todayStr, 'YYYY-MM-DD', true);
  const startMoment = endMoment.clone().subtract(days - 1, 'days');
  const startDate = startMoment.format('YYYY-MM-DD');
  const endDate = todayStr;

  const [rows, holidaysRaw] = await Promise.all([
    db
      .select({
        shiftDate: employeeShiftsTable.shiftDate,
        logId: attendanceLogsTable.id,
        status: attendanceLogsTable.status,
        punctuality: attendanceLogsTable.punctuality,
      })
      .from(employeeShiftsTable)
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

  const byDate = new Map<string, AttendanceTrendPoint>();
  for (let i = 0; i < days; i += 1) {
    const m = startMoment.clone().add(i, 'days');
    const iso = m.format('YYYY-MM-DD');
    byDate.set(iso, {
      date: iso,
      label: m.format('D MMM'),
      onTime: 0,
      late: 0,
      excused: 0,
      absent: 0,
      scheduled: 0,
    });
  }

  for (const r of rows) {
    const bucket = byDate.get(r.shiftDate);
    if (!bucket) continue;
    bucket.scheduled += 1;

    if (!r.logId) {
      if (r.shiftDate < todayStr && !holidayDates.has(r.shiftDate)) {
        bucket.absent += 1;
      }
      continue;
    }

    if (r.status === 'CLOCKED_IN' || r.status === 'CLOCKED_OUT') {
      if (r.punctuality === 'LATE') {
        bucket.late += 1;
      } else {
        bucket.onTime += 1;
      }
    } else if (r.status === 'EXCUSED') {
      bucket.excused += 1;
    } else if (r.status === 'MISSING_CLOCK_OUT') {
      bucket.absent += 1;
    }
  }

  const points = Array.from(byDate.values());
  const totalScheduled = points.reduce((s, p) => s + p.scheduled, 0);
  const totalOnTime = points.reduce((s, p) => s + p.onTime, 0);
  const totalLate = points.reduce((s, p) => s + p.late, 0);
  const totalAbsent = points.reduce((s, p) => s + p.absent, 0);
  const totalPresent = totalOnTime + totalLate;
  const attendanceRatePct =
    totalScheduled > 0 ? Math.round((totalPresent / totalScheduled) * 100) : 0;

  const payload: AttendanceTrendsResponse = {
    days,
    startDate,
    endDate,
    points,
    summary: {
      attendanceRatePct,
      totalScheduled,
      totalPresent,
      totalLate,
      totalAbsent,
    },
  };

  return NextResponse.json(payload, {
    headers: { 'Cache-Control': 'no-store' },
  });
}

