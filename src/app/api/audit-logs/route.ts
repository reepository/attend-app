import { NextResponse, type NextRequest } from 'next/server';
import {
  and,
  asc,
  count,
  desc,
  eq,
  gte,
  ilike,
  lte,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import { db } from '@/db';
import { adminTable, auditLogsTable } from '@/db/schema';
import { getCurrentAdmin } from '@/lib/session';
import { formatBusinessDate, getBusinessTimezone, localDateTimeToUtc } from '@/lib/shifts';

export type AuditLogAction =
  | 'BOOTSTRAP_ADMIN'
  | 'CREATE_ADMIN'
  | 'UPDATE_GEOFENCE'
  | 'ENROLL_FACE'
  | 'DELETE_FACE'
  | 'OVERRIDE_ATTENDANCE'
  | 'EXPORT_CSV';

export type AuditLogSortKey = 'createdAt' | 'action' | 'actorName' | 'targetType';

export interface AuditLogRow {
  id: number;
  createdAtIso: string | null;
  action: AuditLogAction;
  actorName: string;
  actorEmail: string;
  targetType: string | null;
  targetId: string | null;
  metadata: Record<string, unknown> | null;
}

export interface AuditLogsApiResponse {
  rows: AuditLogRow[];
  admins: { id: number; name: string; email: string }[];
  page: number;
  pageSize: number;
  totalCount: number;
  totalPages: number;
  stats: {
    totalCount: number;
    todayCount: number;
    biometricEventsCount: number;
    overrideEventsCount: number;
  };
}

const VALID_ACTIONS = new Set<AuditLogAction>([
  'BOOTSTRAP_ADMIN',
  'CREATE_ADMIN',
  'UPDATE_GEOFENCE',
  'ENROLL_FACE',
  'DELETE_FACE',
  'OVERRIDE_ATTENDANCE',
  'EXPORT_CSV',
]);

const VALID_SORT_KEYS: readonly AuditLogSortKey[] = [
  'createdAt',
  'action',
  'actorName',
  'targetType',
];

export async function GET(request: NextRequest) {
  const admin = await getCurrentAdmin();
  if (!admin) {
    return NextResponse.json({ error: 'Admin session required.' }, { status: 401 });
  }
  if (admin.role !== 'SUPER_ADMIN') {
    return NextResponse.json({ error: 'Super Admin access required.' }, { status: 403 });
  }

  const businessTz = getBusinessTimezone();
  const todayStr = formatBusinessDate(new Date(), businessTz);
  const { searchParams } = request.nextUrl;

  const actionParam = searchParams.get('action') || '';
  const actorIdParam = searchParams.get('actorId') || '';
  const fromDate = searchParams.get('from') || '';
  const toDate = searchParams.get('to') || '';
  const search = (searchParams.get('search') ?? '').trim();

  const rawPage = Number(searchParams.get('page') ?? '1');
  const rawPageSize = Number(searchParams.get('pageSize') ?? '15');
  const rawSortBy = searchParams.get('sortBy') ?? 'createdAt';
  const sortDir = searchParams.get('sortDir') === 'asc' ? 'asc' : 'desc';

  const page = Number.isInteger(rawPage) && rawPage >= 1 ? rawPage : 1;
  const pageSize =
    Number.isInteger(rawPageSize) && rawPageSize >= 1 && rawPageSize <= 100 ? rawPageSize : 15;
  const sortBy: AuditLogSortKey = VALID_SORT_KEYS.includes(rawSortBy as AuditLogSortKey)
    ? (rawSortBy as AuditLogSortKey)
    : 'createdAt';

  const conditions: SQL[] = [];

  if (actionParam && VALID_ACTIONS.has(actionParam as AuditLogAction)) {
    conditions.push(eq(auditLogsTable.action, actionParam as AuditLogAction));
  }

  const actorId = Number(actorIdParam);
  if (actorIdParam && Number.isInteger(actorId) && actorId > 0) {
    conditions.push(eq(auditLogsTable.actorAdminId, actorId));
  }

  if (/^\d{4}-\d{2}-\d{2}$/.test(fromDate)) {
    conditions.push(gte(auditLogsTable.createdAt, localDateTimeToUtc(fromDate, '00:00:00', businessTz)));
  }

  if (/^\d{4}-\d{2}-\d{2}$/.test(toDate)) {
    conditions.push(lte(auditLogsTable.createdAt, localDateTimeToUtc(toDate, '23:59:59', businessTz)));
  }

  if (search) {
    const pattern = `%${search}%`;
    const searchCond = or(
      ilike(adminTable.name, pattern),
      ilike(adminTable.email, pattern),
      ilike(auditLogsTable.targetType, pattern),
      ilike(auditLogsTable.targetId, pattern),
      sql`CAST(${auditLogsTable.metadata} AS TEXT) ILIKE ${pattern}`
    );
    if (searchCond) conditions.push(searchCond);
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

  const sortColumn =
    sortBy === 'action'
      ? auditLogsTable.action
      : sortBy === 'actorName'
        ? adminTable.name
        : sortBy === 'targetType'
          ? auditLogsTable.targetType
          : auditLogsTable.createdAt;

  const orderByClause = sortDir === 'asc' ? asc(sortColumn) : desc(sortColumn);
  const todayStartUtc = localDateTimeToUtc(todayStr, '00:00:00', businessTz);

  const [admins, allStatsRows, [{ value: totalCount }], rawRows] = await Promise.all([
    db
      .select({ id: adminTable.id, name: adminTable.name, email: adminTable.email })
      .from(adminTable)
      .orderBy(asc(adminTable.name)),
    db
      .select({
        action: auditLogsTable.action,
        createdAt: auditLogsTable.createdAt,
      })
      .from(auditLogsTable),
    db
      .select({ value: count() })
      .from(auditLogsTable)
      .leftJoin(adminTable, eq(auditLogsTable.actorAdminId, adminTable.id))
      .where(whereClause),
    db
      .select({
        id: auditLogsTable.id,
        createdAt: auditLogsTable.createdAt,
        action: auditLogsTable.action,
        actorName: adminTable.name,
        actorEmail: adminTable.email,
        targetType: auditLogsTable.targetType,
        targetId: auditLogsTable.targetId,
        metadata: auditLogsTable.metadata,
      })
      .from(auditLogsTable)
      .leftJoin(adminTable, eq(auditLogsTable.actorAdminId, adminTable.id))
      .where(whereClause)
      .orderBy(orderByClause, desc(auditLogsTable.id))
      .limit(pageSize)
      .offset((page - 1) * pageSize),
  ]);

  const rows: AuditLogRow[] = rawRows.map((r) => ({
    id: r.id,
    createdAtIso: r.createdAt ? r.createdAt.toISOString() : null,
    action: r.action,
    actorName: r.actorName ?? 'System',
    actorEmail: r.actorEmail ?? '—',
    targetType: r.targetType,
    targetId: r.targetId,
    metadata:
      r.metadata && typeof r.metadata === 'object'
        ? (r.metadata as Record<string, unknown>)
        : null,
  }));

  const todayCount = allStatsRows.filter(
    (r) => r.createdAt && r.createdAt >= todayStartUtc
  ).length;
  const biometricEventsCount = allStatsRows.filter(
    (r) => r.action === 'ENROLL_FACE' || r.action === 'DELETE_FACE'
  ).length;
  const overrideEventsCount = allStatsRows.filter(
    (r) => r.action === 'OVERRIDE_ATTENDANCE'
  ).length;

  const payload: AuditLogsApiResponse = {
    rows,
    admins,
    page,
    pageSize,
    totalCount,
    totalPages: Math.max(1, Math.ceil(totalCount / pageSize)),
    stats: {
      totalCount: allStatsRows.length,
      todayCount,
      biometricEventsCount,
      overrideEventsCount,
    },
  };

  return NextResponse.json(payload, {
    headers: { 'Cache-Control': 'no-store' },
  });
}

