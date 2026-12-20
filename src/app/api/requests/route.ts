import { NextResponse, type NextRequest } from 'next/server';
import { and, asc, count, desc, eq, ilike, or, type SQL } from 'drizzle-orm';
import { db } from '@/db';
import { adminTable, employeeRequestsTable, employeeTable } from '@/db/schema';
import { getCurrentAdmin } from '@/lib/session';

export type AdminRequestSortKey = 'createdAt' | 'startDate' | 'employeeName' | 'type' | 'status';

export interface AdminRequestRow {
  id: number;
  employeeId: number;
  employeeName: string;
  employeeCode: string;
  type: 'WFH' | 'LEAVE' | 'SICK';
  startDate: string;
  endDate: string;
  reason: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  reviewedByName: string | null;
  reviewNote: string | null;
  createdAtIso: string | null;
}

export interface AdminRequestsApiResponse {
  rows: AdminRequestRow[];
  page: number;
  pageSize: number;
  totalCount: number;
  totalPages: number;
  stats: {
    totalCount: number;
    pendingCount: number;
    approvedCount: number;
    rejectedCount: number;
  };
}

const VALID_SORT_KEYS: readonly AdminRequestSortKey[] = [
  'createdAt',
  'startDate',
  'employeeName',
  'type',
  'status',
];

export async function GET(request: NextRequest) {
  const admin = await getCurrentAdmin();
  if (!admin) {
    return NextResponse.json({ error: 'Admin session required.' }, { status: 401 });
  }

  const sp = request.nextUrl.searchParams;
  const statusParam = sp.get('status') || '';
  const typeParam = sp.get('type') || '';
  const search = (sp.get('search') ?? '').trim();

  const rawPage = Number(sp.get('page') ?? '1');
  const rawPageSize = Number(sp.get('pageSize') ?? '10');
  const rawSortBy = sp.get('sortBy') ?? 'createdAt';
  const sortDir = sp.get('sortDir') === 'asc' ? 'asc' : 'desc';

  const page = Number.isInteger(rawPage) && rawPage >= 1 ? rawPage : 1;
  const pageSize =
    Number.isInteger(rawPageSize) && rawPageSize >= 1 && rawPageSize <= 100 ? rawPageSize : 10;
  const sortBy: AdminRequestSortKey = VALID_SORT_KEYS.includes(rawSortBy as AdminRequestSortKey)
    ? (rawSortBy as AdminRequestSortKey)
    : 'createdAt';

  const conditions: SQL[] = [];
  if (statusParam === 'PENDING' || statusParam === 'APPROVED' || statusParam === 'REJECTED') {
    conditions.push(eq(employeeRequestsTable.status, statusParam));
  }
  if (typeParam === 'WFH' || typeParam === 'LEAVE' || typeParam === 'SICK') {
    conditions.push(eq(employeeRequestsTable.type, typeParam));
  }
  if (search) {
    const pattern = `%${search}%`;
    const cond = or(
      ilike(employeeTable.name, pattern),
      ilike(employeeTable.employeeCode, pattern),
      ilike(employeeRequestsTable.reason, pattern)
    );
    if (cond) conditions.push(cond);
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

  const sortCol =
    sortBy === 'startDate'
      ? employeeRequestsTable.startDate
      : sortBy === 'employeeName'
        ? employeeTable.name
        : sortBy === 'type'
          ? employeeRequestsTable.type
          : sortBy === 'status'
            ? employeeRequestsTable.status
            : employeeRequestsTable.createdAt;
  const orderExpr = sortDir === 'asc' ? asc(sortCol) : desc(sortCol);

  const [allStats, [{ value: totalCount }], rawRows] = await Promise.all([
    db.select({ status: employeeRequestsTable.status }).from(employeeRequestsTable),
    db
      .select({ value: count() })
      .from(employeeRequestsTable)
      .innerJoin(employeeTable, eq(employeeRequestsTable.employeeId, employeeTable.id))
      .where(whereClause),
    db
      .select({
        id: employeeRequestsTable.id,
        employeeId: employeeRequestsTable.employeeId,
        employeeName: employeeTable.name,
        employeeCode: employeeTable.employeeCode,
        type: employeeRequestsTable.type,
        startDate: employeeRequestsTable.startDate,
        endDate: employeeRequestsTable.endDate,
        reason: employeeRequestsTable.reason,
        status: employeeRequestsTable.status,
        reviewedByName: adminTable.name,
        reviewNote: employeeRequestsTable.reviewNote,
        createdAt: employeeRequestsTable.createdAt,
      })
      .from(employeeRequestsTable)
      .innerJoin(employeeTable, eq(employeeRequestsTable.employeeId, employeeTable.id))
      .leftJoin(adminTable, eq(employeeRequestsTable.reviewedByAdminId, adminTable.id))
      .where(whereClause)
      .orderBy(orderExpr, desc(employeeRequestsTable.id))
      .limit(pageSize)
      .offset((page - 1) * pageSize),
  ]);

  const payload: AdminRequestsApiResponse = {
    rows: rawRows.map((r) => ({
      id: r.id,
      employeeId: r.employeeId,
      employeeName: r.employeeName,
      employeeCode: r.employeeCode,
      type: r.type,
      startDate: r.startDate,
      endDate: r.endDate,
      reason: r.reason,
      status: r.status,
      reviewedByName: r.reviewedByName,
      reviewNote: r.reviewNote,
      createdAtIso: r.createdAt ? r.createdAt.toISOString() : null,
    })),
    page,
    pageSize,
    totalCount,
    totalPages: Math.max(1, Math.ceil(totalCount / pageSize)),
    stats: {
      totalCount: allStats.length,
      pendingCount: allStats.filter((s) => s.status === 'PENDING').length,
      approvedCount: allStats.filter((s) => s.status === 'APPROVED').length,
      rejectedCount: allStats.filter((s) => s.status === 'REJECTED').length,
    },
  };

  return NextResponse.json(payload, {
    headers: { 'Cache-Control': 'no-store' },
  });
}

