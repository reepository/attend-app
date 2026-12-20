import type { Metadata } from 'next';
import { RequestsClient } from '@/features/employees';

export const metadata: Metadata = {
  title: 'Attend - Employee Requests',
};

export default function AdminRequestsPage() {
  return <RequestsClient />;
}

