import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { AdminShell } from '@/components/layout/admin-shell';
import { LogoutButton } from '@/components/logout-button';
import { getCurrentAdmin } from '@/lib/session';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export default async function AdminLayout({ children }: { children: ReactNode }) {
  const [admin, cookieStore] = await Promise.all([getCurrentAdmin(), cookies()]);
  if (!admin) {
    redirect('/login');
  }

  const initialCollapsed = cookieStore.get('sidebar-state')?.value === 'closed';

  return (
    <AdminShell
      admin={{
        id: admin.id,
        name: admin.name,
        email: admin.email,
        role: admin.role,
      }}
      initialCollapsed={initialCollapsed}
      logoutSlot={<LogoutButton />}
    >
      {children}
    </AdminShell>
  );
}

