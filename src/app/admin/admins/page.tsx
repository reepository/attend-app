import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { asc } from 'drizzle-orm';
import { AdminsClient } from '@/components/admin/admins-client';
import { db } from '@/db';
import { adminTable } from '@/db/schema';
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

  const admins = await db
    .select({
      id: adminTable.id,
      name: adminTable.name,
      email: adminTable.email,
      role: adminTable.role,
      isActive: adminTable.isActive,
      sessionVersion: adminTable.sessionVersion,
    })
    .from(adminTable)
    .orderBy(asc(adminTable.id));

  return <AdminsClient admins={admins} currentAdminId={currentAdmin.id} />;
}

