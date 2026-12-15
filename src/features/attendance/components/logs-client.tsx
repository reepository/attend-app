'use client';

import { useState, type FormEvent } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  Clock,
  ClipboardList,
  Download,
  RefreshCw,
} from 'lucide-react';
import { overrideAttendanceLog, reviewOvertime } from '@/features/attendance/actions/attendance';
import { fetchApiJson } from '@/lib/api-client';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { DatePicker } from '@/components/ui/date-picker';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';

export interface AttendanceLogViewRow {
  employeeShiftId: number;
  shiftDate: string;
  employeeName: string;
  employeeCode: string;
  shiftName: string;
  startTime: string;
  endTime: string;
  logId: number | null;
  clockInFormatted: string;
  clockOutFormatted: string;
  clockInInputDefault: string;
  clockOutInputDefault: string;
  clockInDistanceMeters: number | null;
  clockOutDistanceMeters: number | null;
  status: string | null;
  punctuality: string | null;
  lateMinutes: number | null;
  regularMinutes: number | null;
  rawOvertimeMinutes: number | null;
  approvedOvertimeMinutes: number | null;
  overtimeStatus: string | null;
  punchSource: string | null;
  adminNote: string | null;
}

interface AttendanceLogsApiResponse {
  logs: AttendanceLogViewRow[];
  employees: { id: number; name: string; employeeCode: string }[];
  businessTz: string;
  todayStr: string;
  fromDate: string;
  toDate: string;
  stats: {
    totalCount: number;
    completedCount: number;
    missingClockOutCount: number;
    pendingOvertimeCount: number;
  };
}

export function LogsClient({
  defaultDate,
  businessTz,
}: {
  defaultDate: string;
  businessTz: string;
}) {
  const qc = useQueryClient();

  const [fromDate, setFromDate] = useState(defaultDate);
  const [toDate, setToDate] = useState(defaultDate);
  const [employeeId, setEmployeeId] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  const [feedback, setFeedback] = useState<{ text: string; isError: boolean } | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const [overrideOpen, setOverrideOpen] = useState(false);
  const [overrideTarget, setOverrideTarget] = useState<AttendanceLogViewRow | null>(null);
  const [overrideStatus, setOverrideStatus] = useState('CLOCKED_OUT');
  const [overrideClockIn, setOverrideClockIn] = useState('');
  const [overrideClockOut, setOverrideClockOut] = useState('');
  const [overrideNote, setOverrideNote] = useState('');

  const { data, isPending, isFetching, isError, error, refetch } = useQuery({
    queryKey: ['attendance-logs', { from: fromDate, to: toDate, status: statusFilter, employeeId }],
    queryFn: ({ signal }) =>
      fetchApiJson<AttendanceLogsApiResponse>(
        '/api/attendance/logs',
        {
          from: fromDate,
          to: toDate,
          status: statusFilter || undefined,
          employeeId: employeeId || undefined,
        },
        signal
      ),
    placeholderData: keepPreviousData,
  });

  const logs = data?.logs ?? [];
  const employees = data?.employees ?? [];

  const exportQuery = new URLSearchParams({
    from: fromDate,
    to: toDate,
    ...(statusFilter ? { status: statusFilter } : {}),
    ...(employeeId ? { employeeId } : {}),
  }).toString();

  const stats = [
    {
      label: 'Scheduled shifts',
      value: data?.stats.totalCount ?? 0,
      icon: CalendarDays,
    },
    {
      label: 'Clocked out',
      value: data?.stats.completedCount ?? 0,
      icon: CheckCircle2,
    },
    {
      label: 'Missing clock-out',
      value: data?.stats.missingClockOutCount ?? 0,
      icon: AlertTriangle,
    },
    {
      label: 'Pending overtime',
      value: data?.stats.pendingOvertimeCount ?? 0,
      icon: Clock,
    },
  ];

  const invalidateAttendanceQueries = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['attendance-logs'] }),
      qc.invalidateQueries({ queryKey: ['today-roster'] }),
      qc.invalidateQueries({ queryKey: ['dashboard-stats'] }),
    ]);
  };

  const handleReviewOvertime = async (logId: number, decision: 'APPROVED' | 'REJECTED') => {
    setBusyKey(`${logId}:${decision}`);
    setFeedback(null);

    const fd = new FormData();
    fd.set('logId', String(logId));
    fd.set('decision', decision);

    const { error: actionError } = await reviewOvertime(fd);
    setBusyKey(null);

    if (actionError) {
      setFeedback({ text: actionError.message, isError: true });
      return;
    }

    setFeedback({
      text: 'Attendance record updated and logged in audit trail.',
      isError: false,
    });
    await invalidateAttendanceQueries();
  };

  const openOverrideModal = (row: AttendanceLogViewRow) => {
    setOverrideTarget(row);
    setOverrideStatus(row.status ?? 'CLOCKED_OUT');
    setOverrideClockIn(row.clockInInputDefault);
    setOverrideClockOut(row.clockOutInputDefault);
    setOverrideNote(row.adminNote ?? '');
    setOverrideOpen(true);
  };

  const handleOverrideSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!overrideTarget) return;
    setBusyKey('override');
    setFeedback(null);

    const fd = new FormData();
    fd.set('employeeShiftId', String(overrideTarget.employeeShiftId));
    fd.set('status', overrideStatus);
    fd.set('clockInTime', overrideClockIn);
    fd.set('clockOutTime', overrideClockOut);
    fd.set('adminNote', overrideNote);

    const { error: actionError } = await overrideAttendanceLog(fd);
    setBusyKey(null);

    if (actionError) {
      setFeedback({ text: actionError.message, isError: true });
      return;
    }

    setOverrideOpen(false);
    setFeedback({
      text: 'Attendance record updated and logged in audit trail.',
      isError: false,
    });
    await invalidateAttendanceQueries();
  };

  return (
    <div className="flex flex-col gap-5 p-5">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {stats.map((stat) => {
          const Icon = stat.icon;
          return (
            <Card key={stat.label}>
              <CardHeader>
                <CardDescription>{stat.label}</CardDescription>
                {isPending ? (
                  <Skeleton className="h-9 w-14" />
                ) : (
                  <CardTitle className="text-3xl font-semibold tabular-nums">
                    {stat.value}
                  </CardTitle>
                )}
                <CardAction>
                  <Icon className="size-4 text-muted-foreground" />
                </CardAction>
              </CardHeader>
            </Card>
          );
        })}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Attendance logs &amp; overrides</CardTitle>
          <CardDescription>
            Filter by shift date ({businessTz}), inspect geofence distances, approve overtime, or
            record manual overrides.
          </CardDescription>
          <CardAction className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="icon-sm"
              aria-label="Refresh logs"
              disabled={isFetching}
              onClick={() => void refetch()}
            >
              <RefreshCw className={`size-4 ${isFetching ? 'animate-spin' : ''}`} />
            </Button>
            <Button
              size="sm"
              nativeButton={false}
              render={<a href={`/api/export.csv?${exportQuery}`} />}
            >
              <Download className="size-4" />
              <span>Export CSV</span>
            </Button>
          </CardAction>
        </CardHeader>

        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-1.5">
              <Label htmlFor="logs-from">From shift date</Label>
              <DatePicker
                id="logs-from"
                value={fromDate}
                onChange={(next) => {
                  setFromDate(next);
                  if (toDate && next > toDate) {
                    setToDate(next);
                  }
                }}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="logs-to">To shift date</Label>
              <DatePicker id="logs-to" value={toDate} onChange={setToDate} />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="logs-employee">Employee</Label>
              <select
                id="logs-employee"
                value={employeeId}
                onChange={(e) => setEmployeeId(e.target.value)}
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground [color-scheme:light] dark:[color-scheme:dark] focus:outline-none focus:ring-2 focus:ring-ring"
              >
                <option value="">All Employees</option>
                {employees.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.name} ({emp.employeeCode})
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="logs-status">Status</Label>
              <select
                id="logs-status"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground [color-scheme:light] dark:[color-scheme:dark] focus:outline-none focus:ring-2 focus:ring-ring"
              >
                <option value="">All Statuses</option>
                <option value="CLOCKED_IN">CLOCKED_IN</option>
                <option value="CLOCKED_OUT">CLOCKED_OUT</option>
                <option value="MISSING_CLOCK_OUT">MISSING_CLOCK_OUT</option>
                <option value="EXCUSED">EXCUSED</option>
              </select>
            </div>
          </div>

          {feedback && (
            <Alert variant={feedback.isError ? 'destructive' : 'default'}>
              {feedback.isError ? <AlertCircle /> : <CheckCircle2 />}
              <AlertTitle>{feedback.isError ? 'Action failed' : 'Updated'}</AlertTitle>
              <AlertDescription>{feedback.text}</AlertDescription>
            </Alert>
          )}

          {isError && (
            <Alert variant="destructive">
              <AlertCircle />
              <AlertTitle>Unable to load attendance logs</AlertTitle>
              <AlertDescription>
                {error instanceof Error ? error.message : 'Failed to load attendance logs.'}
              </AlertDescription>
            </Alert>
          )}

          <div className="overflow-x-auto rounded-lg border border-border">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-border bg-muted/40 text-xs text-muted-foreground font-normal">
                <tr>
                  <th className="py-3 px-4">Shift Date</th>
                  <th className="py-3 px-4">Employee</th>
                  <th className="py-3 px-4">Shift</th>
                  <th className="py-3 px-4">Clock In / Out</th>
                  <th className="py-3 px-4">Distance Audit</th>
                  <th className="py-3 px-4">Status &amp; Anomalies</th>
                  <th className="py-3 px-4">Overtime</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>

              <tbody className="divide-y divide-border">
                {isPending ? (
                  Array.from({ length: 6 }).map((_, i) => (
                    <tr key={`skeleton-${i}`}>
                      {Array.from({ length: 8 }).map((__, colIdx) => (
                        <td key={colIdx} className="py-3.5 px-4">
                          <Skeleton className="h-4 w-full max-w-28" />
                        </td>
                      ))}
                    </tr>
                  ))
                ) : logs.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="p-0">
                      <Empty>
                        <EmptyHeader>
                          <EmptyMedia variant="icon">
                            <ClipboardList />
                          </EmptyMedia>
                          <EmptyTitle>No attendance logs found</EmptyTitle>
                          <EmptyDescription>
                            No scheduled shifts or attendance logs match the selected filters.
                          </EmptyDescription>
                        </EmptyHeader>
                      </Empty>
                    </td>
                  </tr>
                ) : (
                  logs.map((row) => {
                    const isMissingOut = row.status === 'MISSING_CLOCK_OUT';
                    const isLate = row.punctuality === 'LATE';
                    const isManual = row.punchSource === 'ADMIN_MANUAL';

                    const statusVariant = isMissingOut
                      ? 'destructive'
                      : row.status === 'CLOCKED_OUT'
                        ? 'default'
                        : row.status === 'CLOCKED_IN'
                          ? 'secondary'
                          : 'outline';

                    const otVariant =
                      row.overtimeStatus === 'APPROVED'
                        ? 'default'
                        : row.overtimeStatus === 'REJECTED'
                          ? 'destructive'
                          : row.overtimeStatus === 'PENDING'
                            ? 'secondary'
                            : 'outline';

                    return (
                      <tr
                        key={row.employeeShiftId}
                        className={isMissingOut ? 'bg-destructive/5' : 'hover:bg-muted/30'}
                      >
                        <td className="py-3.5 px-4 text-xs text-foreground tabular-nums">
                          {row.shiftDate}
                        </td>

                        <td className="py-3.5 px-4">
                          <div className="font-medium text-foreground">{row.employeeName}</div>
                          <div className="text-xs text-muted-foreground">{row.employeeCode}</div>
                        </td>

                        <td className="py-3.5 px-4">
                          <div className="font-medium text-foreground">{row.shiftName}</div>
                          <div className="text-xs text-muted-foreground tabular-nums">
                            {row.startTime.slice(0, 5)} – {row.endTime.slice(0, 5)}
                          </div>
                        </td>

                        <td className="py-3.5 px-4 text-xs tabular-nums">
                          <div>
                            In: {row.clockInFormatted} / Out: {row.clockOutFormatted}
                          </div>
                          {row.regularMinutes !== null && row.regularMinutes > 0 && (
                            <div className="mt-0.5 text-muted-foreground">
                              {row.regularMinutes}m regular
                            </div>
                          )}
                        </td>

                        <td className="py-3.5 px-4 text-xs text-muted-foreground tabular-nums">
                          <div>
                            In:{' '}
                            {row.clockInDistanceMeters !== null
                              ? `${Math.round(row.clockInDistanceMeters)}m`
                              : '—'}
                          </div>
                          <div>
                            Out:{' '}
                            {row.clockOutDistanceMeters !== null
                              ? `${Math.round(row.clockOutDistanceMeters)}m`
                              : '—'}
                          </div>
                        </td>

                        <td className="py-3.5 px-4">
                          <div className="flex flex-wrap gap-1">
                            <Badge variant={statusVariant}>{row.status ?? 'NOT_STARTED'}</Badge>

                            {isLate && (
                              <Badge variant="destructive">LATE (+{row.lateMinutes ?? 0}m)</Badge>
                            )}

                            {isManual && <Badge variant="secondary">ADMIN_MANUAL</Badge>}
                          </div>

                          {row.adminNote && (
                            <div className="mt-1 text-xs italic text-muted-foreground">
                              Note: {row.adminNote}
                            </div>
                          )}
                        </td>

                        <td className="py-3.5 px-4 text-xs">
                          {row.rawOvertimeMinutes && row.rawOvertimeMinutes > 0 ? (
                            <div className="space-y-1.5">
                              <div className="font-medium text-foreground tabular-nums">
                                Raw: {row.rawOvertimeMinutes}m
                                {row.overtimeStatus === 'APPROVED' &&
                                  ` • Approved: ${row.approvedOvertimeMinutes ?? 0}m`}
                              </div>
                              <Badge variant={otVariant}>{row.overtimeStatus}</Badge>

                              {row.logId && row.overtimeStatus === 'PENDING' && (
                                <div className="flex gap-1.5 pt-0.5">
                                  <Button
                                    type="button"
                                    size="xs"
                                    disabled={busyKey !== null}
                                    onClick={() => handleReviewOvertime(row.logId!, 'APPROVED')}
                                  >
                                    Approve
                                  </Button>
                                  <Button
                                    type="button"
                                    size="xs"
                                    variant="destructive"
                                    disabled={busyKey !== null}
                                    onClick={() => handleReviewOvertime(row.logId!, 'REJECTED')}
                                  >
                                    Reject
                                  </Button>
                                </div>
                              )}
                            </div>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </td>

                        <td className="py-3.5 px-4 text-right">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => openOverrideModal(row)}
                          >
                            Override
                          </Button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      <Dialog open={overrideOpen} onOpenChange={setOverrideOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Manual attendance override</DialogTitle>
            <DialogDescription>
              {overrideTarget
                ? `${overrideTarget.employeeName} • ${overrideTarget.shiftDate}`
                : ''}
            </DialogDescription>
          </DialogHeader>

          <form id="overrideLogForm" onSubmit={handleOverrideSubmit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="overrideStatus">Status</Label>
              <select
                id="overrideStatus"
                value={overrideStatus}
                onChange={(e) => setOverrideStatus(e.target.value)}
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
              >
                <option value="CLOCKED_OUT">CLOCKED_OUT</option>
                <option value="CLOCKED_IN">CLOCKED_IN</option>
                <option value="MISSING_CLOCK_OUT">MISSING_CLOCK_OUT</option>
                <option value="EXCUSED">EXCUSED</option>
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label htmlFor="overrideClockIn">Clock In ({businessTz})</Label>
                <Input
                  id="overrideClockIn"
                  type="time"
                  value={overrideClockIn}
                  onChange={(e) => setOverrideClockIn(e.target.value)}
                  className="[color-scheme:light] dark:[color-scheme:dark]"
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="overrideClockOut">Clock Out ({businessTz})</Label>
                <Input
                  id="overrideClockOut"
                  type="time"
                  value={overrideClockOut}
                  onChange={(e) => setOverrideClockOut(e.target.value)}
                  className="[color-scheme:light] dark:[color-scheme:dark]"
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="overrideNote">Admin note (required for audit log)</Label>
              <Textarea
                id="overrideNote"
                rows={2}
                required
                value={overrideNote}
                onChange={(e) => setOverrideNote(e.target.value)}
                placeholder="e.g. Camera blocked / GPS signal lost at entrance"
              />
            </div>
          </form>

          <DialogFooter>
            <DialogClose
              render={<Button type="button" variant="outline" disabled={busyKey === 'override'} />}
            >
              Cancel
            </DialogClose>
            <Button type="submit" form="overrideLogForm" disabled={busyKey === 'override'}>
              {busyKey === 'override' ? 'Saving...' : 'Save override'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
