import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { fetchWeeklySchedule } from '@/features/shifts';
import { getCurrentAdmin } from '@/lib/session';

const querySchema = z.object({
  weekStart: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Invalid weekStart date')
    .optional(),
  search: z.string().max(100).default(''),
  department: z.string().max(60).default(''),
});

export async function GET(request: NextRequest) {
  const admin = await getCurrentAdmin();
  if (!admin) {
    return NextResponse.json({ error: 'You must be logged in as an admin.' }, { status: 401 });
  }

  const sp = request.nextUrl.searchParams;
  const parsed = querySchema.safeParse({
    weekStart: sp.get('weekStart') ?? undefined,
    search: sp.get('search') ?? undefined,
    department: sp.get('department') ?? undefined,
  });

  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid query.' },
      { status: 400 }
    );
  }

  const data = await fetchWeeklySchedule(parsed.data);
  return NextResponse.json(data, {
    headers: { 'Cache-Control': 'no-store' },
  });
}

