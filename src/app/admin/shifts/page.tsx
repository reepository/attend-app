import type { Metadata } from 'next';
import Link from 'next/link';
import { CalendarDays, CalendarPlus, Hourglass } from 'lucide-react';
import AssignedShiftsDataTable from '@/components/islands/assigned-shifts-data-table';
import { buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { TabItem, Tabs } from '@/components/ui/tabs';
import { getBusinessTimezone } from '@/lib/shifts';
import { fetchAssignedShifts } from '@/lib/shifts-directory';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Attend - Scheduled Shifts',
};

export default async function AdminShiftsPage() {
  const businessTz = getBusinessTimezone();
  const initialAssigned = await fetchAssignedShifts({
    page: 1,
    pageSize: 10,
    sortBy: 'shiftDate',
    sortDir: 'desc',
  });

  return (
    <div className="flex flex-col gap-5 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs>
          <TabItem href="/admin/shifts" active={true}>
            <CalendarDays className="size-4" />
            <span>Scheduled employee shifts</span>
          </TabItem>
          <TabItem href="/admin/shifts/templates" active={false}>
            <Hourglass className="size-4" />
            <span>Shift templates</span>
          </TabItem>
        </Tabs>

        <Link href="/admin/shifts/assign" className={buttonVariants({ size: 'sm' })}>
          <CalendarPlus className="size-4" />
          <span>Assign shift</span>
        </Link>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Scheduled employee shifts ({initialAssigned.totalCount})</CardTitle>
          <CardDescription>
            Concrete shift instances converted from {businessTz} into UTC check-in/out windows.
          </CardDescription>
        </CardHeader>

        <CardContent>
          <AssignedShiftsDataTable initialData={initialAssigned} />
        </CardContent>
      </Card>
    </div>
  );
}

