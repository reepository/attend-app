import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { AdminsClient, AdminStats, CreateAdminDialog } from '@/features/auth';
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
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

  return (
    <div className="flex flex-col gap-5 p-5">
      <AdminStats />

      <Card>
        <CardHeader>
          <CardTitle>Administrator accounts</CardTitle>
          <CardDescription>
            Revoking sessions increments the account&apos;s session version and immediately logs out
            all active devices.
          </CardDescription>
          <CardAction>
            <CreateAdminDialog />
          </CardAction>
        </CardHeader>

        <CardContent>
          <AdminsClient />
        </CardContent>
      </Card>
    </div>
  );
}
