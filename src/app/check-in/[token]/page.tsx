import type { Metadata } from 'next';
import { eq } from 'drizzle-orm';
import { AttendanceScanner } from '@/features/attendance';
import { db } from '@/db';
import { employeeTable } from '@/db/schema';
import { getEffectiveOfficeSettings } from '@/lib/settings';
import {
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

  const formatLocalTime = (d?: Date | null) =>
    d
      ? d.toLocaleTimeString('en-GB', {
          timeZone: businessTz,
          hour: '2-digit',
          minute: '2-digit',
        })
      : '';

  return (
    <main className="flex flex-1 items-center justify-center bg-muted px-4 py-10">
      {!employee || !employee.isActive || !settings || !token ? (
        <div className="w-full max-w-md rounded-2xl border border-red-200 bg-white p-8 text-center shadow-sm">
          <h1 className="text-xl font-bold text-red-700">Invalid Check-In Link</h1>
          <p className="mt-2 text-sm text-slate-600">
            This personal attendance link is invalid, expired, or your account has been archived.
            Please contact your administrator.
          </p>
        </div>
      ) : (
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
      )}
    </main>
  );
}

