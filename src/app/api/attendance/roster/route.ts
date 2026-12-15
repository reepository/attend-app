import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { fetchTodayRoster } from '@/features/attendance';
import { getCurrentAdmin } from '@/lib/session';

const querySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(10),
  sortBy: z
    .enum([
      'employeeName',
      'employeeCode',
      'shiftName',
      'startTime',
      'status',
      'punctuality',
      'clockInAt',
    ])
    .default('startTime'),
  sortDir: z.enum(['asc', 'desc']).default('asc'),
  search: z.string().max(100).default(''),
});

export async function GET(request: NextRequest) {
  const admin = await getCurrentAdmin();
  if (!admin) {
    return NextResponse.json({ error: 'Admin session required.' }, { status: 401 });
  }

  const sp = request.nextUrl.searchParams;
  const parsed = querySchema.safeParse({
    page: sp.get('page') ?? undefined,
    pageSize: sp.get('pageSize') ?? undefined,
    sortBy: sp.get('sortBy') ?? undefined,
    sortDir: sp.get('sortDir') ?? undefined,
    search: sp.get('search') ?? undefined,
  });

  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid query.' },
      { status: 400 }
    );
  }

  const data = await fetchTodayRoster(parsed.data);
  return NextResponse.json(data, {
    headers: { 'Cache-Control': 'no-store' },
  });
}

