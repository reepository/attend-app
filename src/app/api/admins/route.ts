import { NextResponse, type NextRequest } from 'next/server';
import { asc, count, desc, ilike, or } from 'drizzle-orm';
import { db } from '@/db';
import { adminTable } from '@/db/schema';
import { getCurrentAdmin } from '@/lib/session';

export type AdminSortKey = 'id' | 'name' | 'email' | 'role' | 'isActive' | 'sessionVersion';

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
  rows: AdminAccountRow[];
  page: number;
  pageSize: number;
  totalCount: number;
  totalPages: number;
  stats: {
    totalCount: number;
    activeCount: number;
    superAdminCount: number;
    disabledCount: number;
  };
}

const VALID_SORT_KEYS: readonly AdminSortKey[] = [
  'id',
  'name',
  'email',
  'role',
  'isActive',
  'sessionVersion',
];

export async function GET(request: NextRequest) {
  const currentAdmin = await getCurrentAdmin();
  if (!currentAdmin) {
    return NextResponse.json({ error: 'Admin session required.' }, { status: 401 });
  }
  if (currentAdmin.role !== 'SUPER_ADMIN') {
    return NextResponse.json({ error: 'SUPER_ADMIN access required.' }, { status: 403 });
  }

  const { searchParams } = request.nextUrl;
  const rawPage = Number(searchParams.get('page') ?? '1');
  const rawPageSize = Number(searchParams.get('pageSize') ?? '10');
  const rawSortBy = searchParams.get('sortBy') ?? 'id';
  const sortDir = searchParams.get('sortDir') === 'desc' ? 'desc' : 'asc';
  const search = (searchParams.get('search') ?? '').trim();

  const page = Number.isInteger(rawPage) && rawPage >= 1 ? rawPage : 1;
  const pageSize =
    Number.isInteger(rawPageSize) && rawPageSize >= 1 && rawPageSize <= 100 ? rawPageSize : 10;
  const sortBy: AdminSortKey = VALID_SORT_KEYS.includes(rawSortBy as AdminSortKey)
    ? (rawSortBy as AdminSortKey)
    : 'id';

  const whereClause = search
    ? or(ilike(adminTable.name, `%${search}%`), ilike(adminTable.email, `%${search}%`))
    : undefined;

  const sortCol =
    sortBy === 'name'
      ? adminTable.name
      : sortBy === 'email'
        ? adminTable.email
        : sortBy === 'role'
          ? adminTable.role
          : sortBy === 'isActive'
            ? adminTable.isActive
            : sortBy === 'sessionVersion'
              ? adminTable.sessionVersion
              : adminTable.id;

  const orderByClause = sortDir === 'desc' ? desc(sortCol) : asc(sortCol);

  const [allForStats, [{ value: filteredCount }], rows] = await Promise.all([
    db
      .select({
        role: adminTable.role,
        isActive: adminTable.isActive,
      })
      .from(adminTable),
    db.select({ value: count() }).from(adminTable).where(whereClause),
    db
      .select({
        id: adminTable.id,
        name: adminTable.name,
        email: adminTable.email,
        role: adminTable.role,
        isActive: adminTable.isActive,
        sessionVersion: adminTable.sessionVersion,
      })
      .from(adminTable)
      .where(whereClause)
      .orderBy(orderByClause, asc(adminTable.id))
      .limit(pageSize)
      .offset((page - 1) * pageSize),
  ]);

  const activeCount = allForStats.filter((a) => a.isActive).length;
  const superAdminCount = allForStats.filter((a) => a.role === 'SUPER_ADMIN').length;
  const totalPages = Math.max(1, Math.ceil(filteredCount / pageSize));

  const payload: AdminsResponse = {
    currentAdminId: currentAdmin.id,
    rows,
    page,
    pageSize,
    totalCount: filteredCount,
    totalPages,
    stats: {
      totalCount: allForStats.length,
      activeCount,
      superAdminCount,
      disabledCount: allForStats.length - activeCount,
    },
  };

  return NextResponse.json(payload, {
    headers: { 'Cache-Control': 'no-store' },
  });
}
