import { NextResponse, type NextRequest } from 'next/server';
import { db } from '@/db';
import { auditLogsTable } from '@/db/schema';
import { fetchMonthlyPayrollSummary } from '@/features/attendance/services/payroll-summary';
import { generateSafeCsv } from '@/lib/csv';
import { getCurrentAdmin } from '@/lib/session';

export async function GET(request: NextRequest) {
  const admin = await getCurrentAdmin();
  if (!admin) {
    return NextResponse.json({ error: 'Admin session required.' }, { status: 401 });
  }

  const month = request.nextUrl.searchParams.get('month');
  const department = request.nextUrl.searchParams.get('department') ?? '';
  const summary = await fetchMonthlyPayrollSummary({ month, department });

  const toHours = (mins: number) => (mins / 60).toFixed(2);

  const headers = [
    'Month',
    'Employee Code',
    'Employee Name',
    'Department',
    'Scheduled Days',
    'Present Days',
    'Excused Days',
    'Missing Clock-Out Days',
    'Absent Days',
    'Office Days',
    'WFH Days',
    'Late Count',
    'Total Late Minutes',
    'Regular Minutes',
    'Regular Hours',
    'Approved Overtime Minutes',
    'Approved Overtime Hours',
    'Pending Overtime Minutes',
    'Flagged Spoof Punches',
  ];

  const rows = summary.rows.map((r) => [
    summary.month,
    r.employeeCode,
    r.employeeName,
    r.department ?? '',
    r.scheduledDays,
    r.presentDays,
    r.excusedDays,
    r.missingClockOutDays,
    r.absentDays,
    r.officeDays,
    r.wfhDays,
    r.lateCount,
    r.totalLateMinutes,
    r.totalRegularMinutes,
    toHours(r.totalRegularMinutes),
    r.totalApprovedOvertimeMinutes,
    toHours(r.totalApprovedOvertimeMinutes),
    r.pendingOvertimeMinutes,
    r.flaggedSpoofCount,
  ]);

  const csv = generateSafeCsv(headers, rows);

  await db.insert(auditLogsTable).values({
    actorAdminId: admin.id,
    action: 'EXPORT_CSV',
    targetType: 'payroll_summary',
    targetId: summary.month,
    metadata: {
      month: summary.month,
      rowCount: summary.rows.length,
    },
  });

  return new NextResponse(csv, {
    status: 200,
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="payroll-summary-${summary.month}.csv"`,
      'Cache-Control': 'no-store',
    },
  });
}

