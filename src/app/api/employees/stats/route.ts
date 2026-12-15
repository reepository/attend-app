import { NextResponse } from 'next/server';
import { countDistinct } from 'drizzle-orm';
import { db } from '@/db';
import { employeeFaceEmbeddingTable, employeeTable } from '@/db/schema';
import { getCurrentAdmin } from '@/lib/session';

export interface EmployeeStatsResponse {
  totalEmployeesCount: number;
  activeEmployeesCount: number;
  faceEnrolledCount: number;
  offsiteAllowedCount: number;
}

export async function GET() {
  const admin = await getCurrentAdmin();
  if (!admin) {
    return NextResponse.json({ error: 'Admin session required.' }, { status: 401 });
  }

  const [employees, [{ value: faceEnrolledCount }]] = await Promise.all([
    db
      .select({
        isActive: employeeTable.isActive,
        allowOffsite: employeeTable.allowOffsite,
      })
      .from(employeeTable),
    db
      .select({ value: countDistinct(employeeFaceEmbeddingTable.employeeId) })
      .from(employeeFaceEmbeddingTable),
  ]);

  const activeEmployeesCount = employees.filter((e) => e.isActive).length;
  const offsiteAllowedCount = employees.filter((e) => e.isActive && e.allowOffsite).length;

  const payload: EmployeeStatsResponse = {
    totalEmployeesCount: employees.length,
    activeEmployeesCount,
    faceEnrolledCount,
    offsiteAllowedCount,
  };

  return NextResponse.json(payload, {
    headers: { 'Cache-Control': 'no-store' },
  });
}

