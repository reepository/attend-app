import { NextResponse, type NextRequest } from 'next/server';
import {
  fetchMonthlyPayrollSummary,
  type PayrollSortKey,
} from '@/features/attendance/services/payroll-summary';
import { getCurrentAdmin } from '@/lib/session';

const VALID_SORT_KEYS: readonly PayrollSortKey[] = [
  'employeeName',
  'presentDays',
  'absentDays',
  'totalLateMinutes',
  'totalRegularMinutes',
  'totalApprovedOvertimeMinutes',
];

export async function GET(request: NextRequest) {
  const admin = await getCurrentAdmin();
  if (!admin) {
    return NextResponse.json({ error: 'Admin session required.' }, { status: 401 });
  }

  const sp = request.nextUrl.searchParams;
  const month = sp.get('month');
  const search = sp.get('search') ?? '';
  const department = sp.get('department') ?? '';
  const rawSortBy = sp.get('sortBy') ?? 'employeeName';
  const sortDir = sp.get('sortDir') === 'desc' ? 'desc' : 'asc';

  const sortBy: PayrollSortKey = VALID_SORT_KEYS.includes(rawSortBy as PayrollSortKey)
    ? (rawSortBy as PayrollSortKey)
    : 'employeeName';

  const payload = await fetchMonthlyPayrollSummary({
    month,
    search,
    department,
    sortBy,
    sortDir,
  });

  return NextResponse.json(payload, {
    headers: { 'Cache-Control': 'no-store' },
  });
}

