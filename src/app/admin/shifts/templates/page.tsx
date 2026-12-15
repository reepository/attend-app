import type { Metadata } from 'next';
import Link from 'next/link';
import { CalendarDays, Hourglass, Plus } from 'lucide-react';
import { ShiftTemplatesDataTable } from '@/features/shifts';
import { buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { TabItem, Tabs } from '@/components/ui/tabs';
import { getBusinessTimezone } from '@/lib/shifts';

export const metadata: Metadata = {
  title: 'Attend - Shift Templates',
};

export default function AdminShiftTemplatesPage() {
  const businessTz = getBusinessTimezone();

  return (
    <div className="flex flex-col gap-5 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs>
          <TabItem href="/admin/shifts" active={false}>
            <CalendarDays className="size-4" />
            <span>Scheduled employee shifts</span>
          </TabItem>
          <TabItem href="/admin/shifts/templates" active={true}>
            <Hourglass className="size-4" />
            <span>Shift templates</span>
          </TabItem>
        </Tabs>

        <Link href="/admin/shifts/new" className={buttonVariants({ size: 'sm' })}>
          <Plus className="size-4" />
          <span>New shift template</span>
        </Link>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Shift templates</CardTitle>
          <CardDescription>
            Reusable shift definitions in {businessTz} local time.
          </CardDescription>
        </CardHeader>

        <CardContent>
          <ShiftTemplatesDataTable />
        </CardContent>
      </Card>
    </div>
  );
}
