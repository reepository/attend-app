import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { AuditLogsClient } from '@/features/auth';
import { getCurrentAdmin } from '@/lib/session';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Attend - Audit Trail',
};

export default async function AdminAuditLogsPage() {
  const currentAdmin = await getCurrentAdmin();
  if (!currentAdmin || currentAdmin.role !== 'SUPER_ADMIN') {
    redirect('/admin');
  }

  return <AuditLogsClient />;
}

