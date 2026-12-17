import type { Metadata } from 'next';
import { ShieldAlert } from 'lucide-react';
import { AttendanceScanner } from '@/features/attendance';
import { Card, CardContent } from '@/components/ui/card';
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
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
    <main className="flex min-h-svh flex-1 items-center justify-center bg-muted/40 px-4 py-8">
      {!isAuthorized || !settings ? (
        <Card className="w-full max-w-md">
          <CardContent className="p-2">
            <Empty>
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <ShieldAlert className="text-destructive" />
                </EmptyMedia>
                <EmptyTitle>Unauthorized kiosk link</EmptyTitle>
                <EmptyDescription>
                  This kiosk URL is missing or has an invalid access token. Please ask an
                  administrator for the current kiosk link.
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          </CardContent>
        </Card>
      ) : (
        <AttendanceScanner
          mode="KIOSK"
          token={token}
          title="Office attendance kiosk"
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

