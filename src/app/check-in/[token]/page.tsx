import type { Metadata } from 'next';
import { eq } from 'drizzle-orm';
import { ShieldAlert } from 'lucide-react';
import { AttendanceScanner } from '@/features/attendance';
import { EmployeePortal } from '@/features/employees';
import { Card, CardContent } from '@/components/ui/card';
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import { db } from '@/db';
import { employeeTable } from '@/db/schema';
import { getEffectiveOfficeSettings } from '@/lib/settings';
import {
  formatBusinessDate,
  getBusinessTimezone,
  getEmployeeCurrentStatus,
  resolveAllowOffsite,
} from '@/lib/shifts';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Employee Check-In',
  robots: { index: false, follow: false },
};

export default async function PersonalCheckInPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;

  const [employee] = token
    ? await db
        .select({
          id: employeeTable.id,
          name: employeeTable.name,
          employeeCode: employeeTable.employeeCode,
          allowOffsite: employeeTable.allowOffsite,
          isActive: employeeTable.isActive,
        })
        .from(employeeTable)
        .where(eq(employeeTable.personalToken, token))
        .limit(1)
    : [];

  const [settings, currentStatus] = employee?.isActive
    ? await Promise.all([
        getEffectiveOfficeSettings(),
        getEmployeeCurrentStatus(employee.id),
      ])
    : [null, null];

  const businessTz = getBusinessTimezone();
  const todayStr = formatBusinessDate(new Date(), businessTz);

  const formatLocalTime = (d?: Date | null) =>
    d
      ? d.toLocaleTimeString('en-GB', {
          timeZone: businessTz,
          hour: '2-digit',
          minute: '2-digit',
        })
      : '';

  return (
    <main className="flex min-h-svh flex-1 items-center justify-center bg-muted/40 px-4 py-8">
      {!employee || !employee.isActive || !settings || !token ? (
        <Card className="w-full max-w-md">
          <CardContent className="p-2">
            <Empty>
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <ShieldAlert className="text-destructive" />
                </EmptyMedia>
                <EmptyTitle>Invalid check-in link</EmptyTitle>
                <EmptyDescription>
                  This personal attendance link is invalid, expired, or your account has been
                  archived. Please contact your administrator.
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          </CardContent>
        </Card>
      ) : (
        <EmployeePortal
          token={token}
          todayStr={todayStr}
          scannerSlot={
            <AttendanceScanner
              mode="PERSONAL"
              token={token}
              title={`Welcome, ${employee.name}`}
              subtitle={`Employee ID: ${employee.employeeCode}`}
              officeName={settings.officeName}
              geofenceEnabled={settings.geofenceEnabled}
              officeLat={settings.latitude}
              officeLng={settings.longitude}
              officeRadiusMeters={settings.radiusMeters}
              allowOffsite={resolveAllowOffsite(
                employee.allowOffsite,
                currentStatus?.locationOverride
              )}
              audioMode={settings.audioMode}
              audioVolume={settings.audioVolume}
              initialStatus={
                currentStatus
                  ? {
                      state: currentStatus.state,
                      shiftName: currentStatus.shiftName,
                      clockInTime: formatLocalTime(currentStatus.clockInAt),
                      clockOutTime: formatLocalTime(currentStatus.clockOutAt),
                      shiftWindow:
                        currentStatus.startAtUTC && currentStatus.endAtUTC
                          ? `${formatLocalTime(currentStatus.startAtUTC)} – ${formatLocalTime(currentStatus.endAtUTC)}`
                          : undefined,
                    }
                  : undefined
              }
            />
          }
        />
      )}
    </main>
  );
}

