import type { Metadata } from 'next';
import { LogsClient } from '@/features/attendance';
import { formatBusinessDate, getBusinessTimezone } from '@/lib/shifts';

export const metadata: Metadata = {
  title: 'Attend - Attendance Logs',
};

export default function AdminLogsPage() {
  const businessTz = getBusinessTimezone();
  const todayStr = formatBusinessDate(new Date(), businessTz);

  return <LogsClient defaultDate={todayStr} businessTz={businessTz} />;
}
