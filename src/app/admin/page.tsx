import type { Metadata } from 'next';
import { DashboardStats, RosterDataTable } from '@/features/attendance';
import { formatBusinessDate } from '@/lib/shifts';
import moment from 'moment';

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

export const metadata: Metadata = {
  title: 'Attend - Dashboard',
};

export default function AdminDashboardPage() {
  const todayStr = formatBusinessDate();

  return (
    <div className="flex flex-col gap-5 p-5">
      <DashboardStats />

      <Card>
        <CardHeader>
          <CardTitle>Today&apos;s attendance roster</CardTitle>
          <CardDescription>
            Live attendance schedule and check-in status for{' '}
            {moment(todayStr).format('MMMM DD, YYYY')}.
          </CardDescription>
        </CardHeader>

        <CardContent>
          <RosterDataTable />
        </CardContent>
      </Card>
    </div>
  );
}
