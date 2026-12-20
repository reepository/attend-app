import type { Metadata } from 'next';
import { PayrollSummaryClient } from '@/features/attendance';
import { formatBusinessDate, getBusinessTimezone } from '@/lib/shifts';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Attend - Monthly Payroll',
};

export default function AdminPayrollPage() {
  const defaultMonth = formatBusinessDate(new Date(), getBusinessTimezone()).slice(0, 7);
  return <PayrollSummaryClient defaultMonth={defaultMonth} />;
}

