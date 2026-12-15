import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { asc, eq, isNull } from 'drizzle-orm';
import { AssignShiftForm } from '@/components/admin/assign-shift-form';
import { buttonVariants } from '@/components/ui/button';
import { db } from '@/db';
import { employeeTable, shiftsTable } from '@/db/schema';
import { formatBusinessDate, getBusinessTimezone } from '@/lib/shifts';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Attend - Assign Shift',
};

export default async function AssignShiftPage() {
  const todayStr = formatBusinessDate();
  const businessTz = getBusinessTimezone();

  const [activeShifts, activeEmployees] = await Promise.all([
    db
      .select({
        id: shiftsTable.id,
        name: shiftsTable.name,
        startTime: shiftsTable.startTime,
        endTime: shiftsTable.endTime,
      })
      .from(shiftsTable)
      .where(isNull(shiftsTable.archivedAt))
      .orderBy(asc(shiftsTable.id)),
    db
      .select({
        id: employeeTable.id,
        name: employeeTable.name,
        employeeCode: employeeTable.employeeCode,
      })
      .from(employeeTable)
      .where(eq(employeeTable.isActive, true))
      .orderBy(asc(employeeTable.name)),
  ]);

  return (
    <div className="flex flex-col gap-5 p-5">
      <div>
        <Link
          href="/admin/shifts"
          className={`w-max ${buttonVariants({ variant: 'ghost', size: 'sm' })}`}
        >
          <ArrowLeft className="size-4" />
          <span>Back to shifts</span>
        </Link>
      </div>

      <AssignShiftForm
        activeShifts={activeShifts}
        activeEmployees={activeEmployees}
        todayStr={todayStr}
        businessTz={businessTz}
      />
    </div>
  );
}

