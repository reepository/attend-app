import { NextResponse } from 'next/server';
import { getCurrentAdmin } from '@/lib/session';
import { getEffectiveOfficeSettings, type EffectiveOfficeSettings } from '@/lib/settings';
import { getBusinessTimezone } from '@/lib/shifts';

export interface SettingsApiResponse {
  settings: EffectiveOfficeSettings;
  businessTz: string;
  kioskToken: string;
  isSuperAdmin: boolean;
}

export async function GET() {
  const admin = await getCurrentAdmin();
  if (!admin) {
    return NextResponse.json({ error: 'Admin session required.' }, { status: 401 });
  }

  const settings = await getEffectiveOfficeSettings();
  const payload: SettingsApiResponse = {
    settings,
    businessTz: getBusinessTimezone(),
    kioskToken: process.env.KIOSK_ACCESS_TOKEN ?? '',
    isSuperAdmin: admin.role === 'SUPER_ADMIN',
  };

  return NextResponse.json(payload, {
    headers: { 'Cache-Control': 'no-store' },
  });
}

