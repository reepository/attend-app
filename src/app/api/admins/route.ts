import { NextResponse } from 'next/server';
import { asc } from 'drizzle-orm';
import { db } from '@/db';
import { adminTable } from '@/db/schema';
import { getCurrentAdmin } from '@/lib/session';

export interface AdminAccountRow {
  id: number;
  name: string;
  email: string;
  role: string;
  isActive: boolean;
  sessionVersion: number;
}

export interface AdminsResponse {
  currentAdminId: number;
  admins: AdminAccountRow[];
  stats: {
    totalCount: number;
    activeCount: number;
    superAdminCount: number;
    disabledCount: number;
  };
}

export async function GET() {
  const currentAdmin = await getCurrentAdmin();
  if (!currentAdmin) {
    return NextResponse.json({ error: 'Admin session required.' }, { status: 401 });
  }
  if (currentAdmin.role !== 'SUPER_ADMIN') {
    return NextResponse.json({ error: 'SUPER_ADMIN access required.' }, { status: 403 });
  }

  const admins = await db
    .select({
      id: adminTable.id,
      name: adminTable.name,
      email: adminTable.email,
      role: adminTable.role,
      isActive: adminTable.isActive,
      sessionVersion: adminTable.sessionVersion,
    })
    .from(adminTable)
    .orderBy(asc(adminTable.id));

  const activeCount = admins.filter((a) => a.isActive).length;
  const superAdminCount = admins.filter((a) => a.role === 'SUPER_ADMIN').length;

  const payload: AdminsResponse = {
    currentAdminId: currentAdmin.id,
    admins,
    stats: {
      totalCount: admins.length,
      activeCount,
      superAdminCount,
      disabledCount: admins.length - activeCount,
    },
  };

  return NextResponse.json(payload, {
    headers: { 'Cache-Control': 'no-store' },
  });
}

