import type { Metadata } from 'next';
import { AttendanceTrendChart, DashboardStats, RosterDataTable } from '@/features/attendance';
import { formatFullDate } from '@/lib/date';
import { formatBusinessDate } from '@/lib/shifts';

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

export const metadata: Metadata = {
  title: 'Attend - Dashboard',
};

export default function AdminDashboardPage() {
  const todayStr = formatBusinessDate();

  return (
    <div className="flex min-w-0 flex-col gap-5 p-5">
      <DashboardStats />

      <AttendanceTrendChart />

      <Card>
        <CardHeader>
          <CardTitle>Today&apos;s attendance roster</CardTitle>
          <CardDescription>
            Live attendance schedule and check-in status for{' '}
            {formatFullDate(todayStr)}.
          </CardDescription>
        </CardHeader>

        <CardContent>
          <RosterDataTable />
        </CardContent>
      </Card>
    </div>
  );
}
