import type { Metadata } from 'next';
import { count, eq } from 'drizzle-orm';
import RosterDataTable from '@/components/islands/roster-data-table';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { db } from '@/db';
import { attendanceLogsTable, employeeShiftsTable, employeeTable } from '@/db/schema';
import { fetchTodayRoster } from '@/lib/roster';
import { formatBusinessDate } from '@/lib/shifts';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Attend - Dashboard',
};

export default async function AdminDashboardPage() {
  const todayStr = formatBusinessDate();

  const [[{ value: activeEmployeeCount }], todayStatsRows, initialRoster] = await Promise.all([
    db
      .select({ value: count() })
      .from(employeeTable)
      .where(eq(employeeTable.isActive, true)),
    db
      .select({
        status: attendanceLogsTable.status,
        punctuality: attendanceLogsTable.punctuality,
      })
      .from(employeeShiftsTable)
      .leftJoin(attendanceLogsTable, eq(attendanceLogsTable.employeeShiftId, employeeShiftsTable.id))
      .where(eq(employeeShiftsTable.shiftDate, todayStr)),
    fetchTodayRoster({
      page: 1,
      pageSize: 10,
      sortBy: 'startTime',
      sortDir: 'asc',
    }),
  ]);

  const clockedInCount = todayStatsRows.filter(
    (r) => r.status === 'CLOCKED_IN' || r.status === 'CLOCKED_OUT'
  ).length;
  const lateCount = todayStatsRows.filter((r) => r.punctuality === 'LATE').length;

  return (
    <div className="flex flex-col gap-5 p-5">
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
        <Card>
          <CardHeader className="pb-0">
            <CardTitle className="text-sm text-muted-foreground font-normal!">
              Active employees
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-foreground text-3xl">{activeEmployeeCount}</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-0">
            <CardTitle className="text-sm text-muted-foreground font-normal!">
              Scheduled today
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-foreground text-3xl">{todayStatsRows.length}</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-0">
            <CardTitle className="text-sm text-muted-foreground font-normal!">
              Present / Clocked In
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-foreground text-3xl">{clockedInCount}</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-0">
            <CardTitle className="text-sm text-muted-foreground font-normal!">
              Late arrivals today
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-foreground text-3xl">{lateCount}</p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Today&apos;s attendance roster</CardTitle>
        </CardHeader>
        <CardContent>
          <RosterDataTable initialData={initialRoster} />
        </CardContent>
      </Card>
    </div>
  );
}

