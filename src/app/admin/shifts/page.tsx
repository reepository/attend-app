import type { Metadata } from 'next';
import Link from 'next/link';
import { CalendarDays, CalendarPlus, Hourglass } from 'lucide-react';
import { AssignedShiftsDataTable } from '@/features/shifts';
import { buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { TabItem, Tabs } from '@/components/ui/tabs';
import { getBusinessTimezone } from '@/lib/shifts';

export const metadata: Metadata = {
  title: 'Attend - Scheduled Shifts',
};

export default function AdminShiftsPage() {
  const businessTz = getBusinessTimezone();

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
          <CardTitle>Scheduled employee shifts</CardTitle>
          <CardDescription>
            Concrete shift instances converted from {businessTz} into UTC check-in/out windows.
          </CardDescription>
        </CardHeader>

        <CardContent>
          <AssignedShiftsDataTable />
        </CardContent>
      </Card>
    </div>
  );
}
