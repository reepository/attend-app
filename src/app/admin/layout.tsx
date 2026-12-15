import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { AdminShell } from '@/components/layout/admin-shell';
import { logoutAdmin } from '@/features/auth';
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

  const sidebarCookie = cookieStore.get('sidebar_state')?.value;
  const defaultOpen = sidebarCookie ? sidebarCookie === 'true' : true;

  return (
    <AdminShell
      admin={{
        id: admin.id,
        name: admin.name,
        email: admin.email,
        role: admin.role,
      }}
      defaultOpen={defaultOpen}
      onLogout={logoutAdmin}
    >
      {children}
    </AdminShell>
  );
}
