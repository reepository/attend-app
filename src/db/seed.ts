import 'dotenv/config';
import { count } from 'drizzle-orm';

import { db } from './index';
import { adminTable, auditLogsTable, officeSettingTable, shiftsTable } from './schema';
import { hashPassword } from '@/lib/auth';

async function seedInitialAdmin() {
  const [{ value: adminCount }] = await db.select({ value: count() }).from(adminTable);

  if (adminCount > 0) {
    console.log(`[admins] Skipping: ${adminCount} admin(s) already exist`);
    return null;
  }

  const email = import.meta.env?.INITIAL_ADMIN_EMAIL || process.env.INITIAL_ADMIN_EMAIL;
  const name = import.meta.env?.INITIAL_ADMIN_NAME || process.env.INITIAL_ADMIN_NAME;
  const password = import.meta.env?.INITIAL_ADMIN_PASSWORD || process.env.INITIAL_ADMIN_PASSWORD;

  const ifInitialCredentialMissing = !email || !name || !password;

  if (ifInitialCredentialMissing) {
    console.warn(
      `[admins] Skipping: missing INITIAL_ADMIN_EMAIL or INITIAL_ADMIN_NAME or INITIAL_ADMIN_PASSWORD environment variables`
    );

    return null;
  }

  const hashedPassword = await hashPassword(password);

  const [newAdmin] = await db
    .insert(adminTable)
    .values({
      email: email.trim().toLowerCase(),
      name,
      passwordHash: hashedPassword,
      role: 'SUPER_ADMIN',
      isActive: true,
    })
    .returning({ id: adminTable.id, email: adminTable.email });

  await db.insert(auditLogsTable).values({
    actorAdminId: newAdmin.id,
    action: 'BOOTSTRAP_ADMIN',
    targetId: String(newAdmin.id),
    targetType: 'admin',
    metadata: { email: newAdmin.email, source: 'cli-seed' },
  });

  console.log(`[admins] Created initial admin: ${newAdmin.email}`);
  return newAdmin;
}

async function seedOfficeSettings() {
  const [{ value: settingCount }] = await db.select({ value: count() }).from(officeSettingTable);

  if (settingCount > 0) {
    console.log(`[office_setting] Skipping: ${settingCount} office setting(s) already exist`);
    return null;
  }

  const latitude = parseFloat(import.meta.env?.OFFICE_LATITUDE ?? process.env.OFFICE_LATITUDE);
  const longitude = parseFloat(import.meta.env?.OFFICE_LONGITUDE ?? process.env.OFFICE_LONGITUDE);
  const radiusMeters = parseInt(
    import.meta.env?.OFFICE_RADIUS_METERS ?? process.env.OFFICE_RADIUS_METERS,
    10
  );
  const maxGPSAccuracyMeters = parseInt(
    import.meta.env?.MAX_GPS_ACCURACY_METERS ?? process.env.MAX_GPS_ACCURACY_METERS,
    10
  );
  const geofenceEnabled = import.meta.env?.GEOFENCE_ENABLED ?? process.env.GEOFENCE_ENABLED;

  const initialValueNotExist =
    Number.isNaN(latitude) ||
    Number.isNaN(longitude) ||
    !radiusMeters ||
    !maxGPSAccuracyMeters ||
    !geofenceEnabled;

  if (initialValueNotExist) {
    console.warn(
      `[office_setting] Skipping: missing latitude or longitude or radiusMeters or maxGPSAccuracyMeters or geofenceEnabled environment variables`
    );

    return null;
  }

  await db.insert(officeSettingTable).values({
    officeName: 'Attend',
    geofenceEnabled: geofenceEnabled === 'true',
    latitude,
    longitude,
    radiusMeters,
    maxGPSAccuracyMeters,
  });

  console.log(`[office_setting] Created default office setting`);
}

async function seedDefaultShifts() {
  const [{ value: shiftCount }] = await db.select({ value: count() }).from(shiftsTable);

  if (shiftCount > 0) {
    console.log(`[shifts] Skipping: ${shiftCount} shift(s) already exist`);
    return null;
  }

  await db.insert(shiftsTable).values([
    {
      name: 'Morning Shift',
      startTime: '08:00:00',
      endTime: '17:00:00',
      crossesMidnight: false,
      graceLateMinutes: 5,
    },
    {
      name: 'Night Shift',
      startTime: '22:00:00',
      endTime: '06:00:00',
      crossesMidnight: true,
      graceLateMinutes: 5,
    },
  ]);

  console.log('[shifts] Seeded default Morning and Night shift templates.');
}

async function main() {
  console.log('Starting database seed....\n');
  const startTime = Date.now();

  await seedInitialAdmin();
  await seedOfficeSettings();
  await seedDefaultShifts();

  const elapsedTime = Date.now() - startTime;
  console.log(`Database seed completed in ${elapsedTime}ms`);
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error('Database seed failed:', error);
    process.exit(1);
  });
