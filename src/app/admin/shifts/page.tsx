import type { Metadata } from 'next';
import Link from 'next/link';
import { CalendarDays, CalendarPlus, Hourglass } from 'lucide-react';
import { AssignedShiftsDataTable, ShiftStats } from '@/features/shifts';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { getBusinessTimezone } from '@/lib/shifts';

export const metadata: Metadata = {
  title: 'Attend - Scheduled Shifts',
};

export default function AdminShiftsPage() {
  const businessTz = getBusinessTimezone();

  return (
    <div className="flex flex-col gap-5 p-5">
      <ShiftStats />

      <Tabs value="assigned">
        <TabsList>
          <TabsTrigger value="assigned" nativeButton={false} render={<Link href="/admin/shifts" />}>
            <CalendarDays className="size-4" />
            <span>Scheduled employee shifts</span>
          </TabsTrigger>
          <TabsTrigger
            value="templates"
            nativeButton={false}
            render={<Link href="/admin/shifts/templates" />}
          >
            <Hourglass className="size-4" />
            <span>Shift templates</span>
          </TabsTrigger>
        </TabsList>
      </Tabs>

      <Card>
        <CardHeader>
          <CardTitle>Scheduled employee shifts</CardTitle>
          <CardDescription>
            Concrete shift instances converted from {businessTz} into UTC check-in/out windows.
          </CardDescription>
          <CardAction>
            <Button size="sm" nativeButton={false} render={<Link href="/admin/shifts/assign" />}>
              <CalendarPlus className="size-4" />
              <span>Assign shift</span>
            </Button>
          </CardAction>
        </CardHeader>

        <CardContent>
          <AssignedShiftsDataTable />
        </CardContent>
      </Card>
    </div>
  );
}
