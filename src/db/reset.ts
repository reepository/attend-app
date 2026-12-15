import 'dotenv/config';
import { sql } from 'drizzle-orm';
import { db } from './index';

async function main() {
  await db.execute(sql`
    TRUNCATE TABLE
      "attendanceLogs",
      "employeeShifts",
      "employeeFaceEmbeddings",
      "employees",
      "shifts",
      "officeSettings",
      "auditLogs",
      "adminSessions",
      "admins"
    RESTART IDENTITY CASCADE
  `);
  console.log('Database cleared!');
  process.exit(0);
}

main();
