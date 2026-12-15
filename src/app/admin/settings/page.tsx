import type { Metadata } from 'next';
import { SettingsClient } from '@/components/admin/settings-client';
import { getCurrentAdmin } from '@/lib/session';
import { getEffectiveOfficeSettings } from '@/lib/settings';
import { getBusinessTimezone } from '@/lib/shifts';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Attend - Settings',
};

export default async function AdminSettingsPage() {
  const [currentAdmin, settings] = await Promise.all([
    getCurrentAdmin(),
    getEffectiveOfficeSettings(),
  ]);

  const businessTz = getBusinessTimezone();
  const kioskToken = process.env.KIOSK_ACCESS_TOKEN ?? '';

  return (
    <SettingsClient
      settings={settings}
      businessTz={businessTz}
      kioskToken={kioskToken}
      isSuperAdmin={currentAdmin?.role === 'SUPER_ADMIN'}
    />
  );
}

