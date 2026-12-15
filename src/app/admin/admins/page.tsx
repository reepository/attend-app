import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { AdminsClient } from '@/features/auth';
import { getCurrentAdmin } from '@/lib/session';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Attend - Admins',
};

export default async function AdminAccountsPage() {
  const currentAdmin = await getCurrentAdmin();
  if (!currentAdmin || currentAdmin.role !== 'SUPER_ADMIN') {
    redirect('/admin');
  }

  return <AdminsClient />;
}
