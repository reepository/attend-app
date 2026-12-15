import type { Metadata } from 'next';
import { AttendanceScanner } from '@/components/islands/attendance-scanner';
import { verifyTimingSafeToken } from '@/lib/auth';
import { getEffectiveOfficeSettings } from '@/lib/settings';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Kiosk Check-In',
  robots: { index: false, follow: false },
};

export default async function KioskCheckInPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const params = await searchParams;
  const token = params.token ?? '';
  const expectedToken = process.env.KIOSK_ACCESS_TOKEN ?? '';

  const isAuthorized = Boolean(
    expectedToken && token && verifyTimingSafeToken(token, expectedToken)
  );

  const settings = isAuthorized ? await getEffectiveOfficeSettings() : null;

  return (
    <main className="flex flex-1 items-center justify-center bg-muted px-4 py-10">
      {!isAuthorized || !settings ? (
        <div className="w-full max-w-md rounded-2xl border border-red-200 bg-white p-8 text-center shadow-sm">
          <h1 className="text-xl font-bold text-red-700">Unauthorized Kiosk Link</h1>
          <p className="mt-2 text-sm text-slate-600">
            This kiosk URL is missing or has an invalid access token. Please ask an administrator
            for the current kiosk link.
          </p>
        </div>
      ) : (
        <AttendanceScanner
          mode="KIOSK"
          token={token}
          title="Office Attendance Kiosk"
          subtitle="Stand in front of the camera and verify your face to clock in or out."
          officeName={settings.officeName}
          geofenceEnabled={settings.geofenceEnabled}
          officeLat={settings.latitude}
          officeLng={settings.longitude}
          officeRadiusMeters={settings.radiusMeters}
          audioMode={settings.audioMode}
          audioVolume={settings.audioVolume}
        />
      )}
    </main>
  );
}

