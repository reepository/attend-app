import type { Metadata } from 'next';
import Link from 'next/link';
import { CalendarDays, Hourglass, Plus } from 'lucide-react';
import ShiftTemplatesDataTable from '@/components/islands/shift-templates-data-table';
import { buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { TabItem, Tabs } from '@/components/ui/tabs';
import { getBusinessTimezone } from '@/lib/shifts';
import { fetchShiftTemplates } from '@/lib/shifts-directory';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Attend - Shift Templates',
};

export default async function AdminShiftTemplatesPage() {
  const businessTz = getBusinessTimezone();
  const initialTemplates = await fetchShiftTemplates({
    page: 1,
    pageSize: 10,
    sortBy: 'id',
    sortDir: 'asc',
  });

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
          <CardTitle>Shift templates ({initialTemplates.totalCount})</CardTitle>
          <CardDescription>
            Reusable shift definitions in {businessTz} local time.
          </CardDescription>
        </CardHeader>

        <CardContent>
          <ShiftTemplatesDataTable initialData={initialTemplates} />
        </CardContent>
      </Card>
    </div>
  );
}

