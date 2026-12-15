import type { Metadata } from 'next';
import Link from 'next/link';
import { CalendarDays, Hourglass } from 'lucide-react';
import { CreateShiftDialog, ShiftStats, ShiftTemplatesDataTable } from '@/features/shifts';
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
  title: 'Attend - Shift Templates',
};

export default function AdminShiftTemplatesPage() {
  const businessTz = getBusinessTimezone();

  return (
    <div className="flex flex-col gap-5 p-5">
      <ShiftStats />

      <Tabs value="templates">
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
          <CardTitle>Shift templates</CardTitle>
          <CardDescription>
            Reusable shift definitions in {businessTz} local time.
          </CardDescription>
          <CardAction>
            <CreateShiftDialog />
          </CardAction>
        </CardHeader>

        <CardContent>
          <ShiftTemplatesDataTable />
        </CardContent>
      </Card>
    </div>
  );
}
