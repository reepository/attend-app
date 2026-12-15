'use client';

import { useRef, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { overrideAttendanceLog, reviewOvertime } from '@/features/attendance/actions/attendance';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { cn } from '@/lib/utils';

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

export function LogsClient({
  logs,
  employees,
  businessTz,
  fromDate,
  toDate,
  statusFilter,
  employeeIdParam,
  exportQuery,
}: {
  logs: AttendanceLogViewRow[];
  employees: { id: number; name: string; employeeCode: string }[];
  businessTz: string;
  fromDate: string;
  toDate: string;
  statusFilter: string;
  employeeIdParam: string;
  exportQuery: string;
}) {
  const router = useRouter();
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [feedback, setFeedback] = useState<{ text: string; isError: boolean } | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const [overrideTarget, setOverrideTarget] = useState<AttendanceLogViewRow | null>(null);
  const [overrideStatus, setOverrideStatus] = useState('CLOCKED_OUT');
  const [overrideClockIn, setOverrideClockIn] = useState('');
  const [overrideClockOut, setOverrideClockOut] = useState('');
  const [overrideNote, setOverrideNote] = useState('');

  const handleFilterSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const params = new URLSearchParams();
    const from = String(fd.get('from') ?? '');
    const to = String(fd.get('to') ?? '');
    const employeeId = String(fd.get('employeeId') ?? '');
    const status = String(fd.get('status') ?? '');
    if (from) params.set('from', from);
    if (to) params.set('to', to);
    if (employeeId) params.set('employeeId', employeeId);
    if (status) params.set('status', status);
    router.push(`/admin/logs?${params.toString()}`);
  };

  const handleReviewOvertime = async (logId: number, decision: 'APPROVED' | 'REJECTED') => {
    setBusyKey(`${logId}:${decision}`);
    setFeedback(null);
    const fd = new FormData();
    fd.set('logId', String(logId));
    fd.set('decision', decision);
    const { error } = await reviewOvertime(fd);
    setBusyKey(null);
    if (error) {
      setFeedback({ text: error.message, isError: true });
      return;
    }
    setFeedback({
      text: 'Attendance record updated and logged in audit trail.',
      isError: false,
    });
    router.refresh();
  };

  const openOverrideModal = (row: AttendanceLogViewRow) => {
    setOverrideTarget(row);
    setOverrideStatus(row.status ?? 'CLOCKED_OUT');
    setOverrideClockIn(row.clockInInputDefault);
    setOverrideClockOut(row.clockOutInputDefault);
    setOverrideNote(row.adminNote ?? '');
    dialogRef.current?.showModal();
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

    const { error } = await overrideAttendanceLog(fd);
    setBusyKey(null);
    if (error) {
      setFeedback({ text: error.message, isError: true });
      return;
    }

    dialogRef.current?.close();
    setFeedback({
      text: 'Attendance record updated and logged in audit trail.',
      isError: false,
    });
    router.refresh();
  };

  return (
    <div className="flex flex-col gap-5 p-5">
      {feedback && (
        <div
          className={
            feedback.isError
              ? 'rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-600'
              : 'rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700'
          }
        >
          {feedback.text}
        </div>
      )}

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-4">
          <div>
            <CardTitle>Attendance Logs &amp; Overrides</CardTitle>
            <CardDescription>
              Filter by shift date ({businessTz}), inspect geofence distances, approve overtime, or
              record manual overrides.
            </CardDescription>
          </div>

          <a
            href={`/api/export.csv?${exportQuery}`}
            className="inline-flex items-center justify-center rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
          >
            Export CSV
          </a>
        </CardHeader>

        <CardContent>
          <form
            onSubmit={handleFilterSubmit}
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end"
          >
            <div>
              <label htmlFor="from" className="block text-xs font-medium text-muted-foreground mb-1">
                From Shift Date
              </label>
              <input
                id="from"
                name="from"
                type="date"
                defaultValue={fromDate}
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground [color-scheme:light] dark:[color-scheme:dark]"
              />
            </div>

            <div>
              <label htmlFor="to" className="block text-xs font-medium text-muted-foreground mb-1">
                To Shift Date
              </label>
              <input
                id="to"
                name="to"
                type="date"
                defaultValue={toDate}
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground [color-scheme:light] dark:[color-scheme:dark]"
              />
            </div>

            <div>
              <label
                htmlFor="employeeId"
                className="block text-xs font-medium text-muted-foreground mb-1"
              >
                Employee
              </label>
              <select
                id="employeeId"
                name="employeeId"
                defaultValue={employeeIdParam}
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground [color-scheme:light] dark:[color-scheme:dark]"
              >
                <option value="">All Employees</option>
                {employees.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.name} ({emp.employeeCode})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="status"
                className="block text-xs font-medium text-muted-foreground mb-1"
              >
                Status
              </label>
              <select
                id="status"
                name="status"
                defaultValue={statusFilter}
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground [color-scheme:light] dark:[color-scheme:dark]"
              >
                <option value="">All Statuses</option>
                <option value="CLOCKED_IN">CLOCKED_IN</option>
                <option value="CLOCKED_OUT">CLOCKED_OUT</option>
                <option value="MISSING_CLOCK_OUT">MISSING_CLOCK_OUT</option>
                <option value="EXCUSED">EXCUSED</option>
              </select>
            </div>

            <div className="flex gap-2">
              <Button type="submit" variant="outline" className="w-full h-9">
                Apply Filters
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="pt-6">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-border text-xs text-muted-foreground font-normal">
                <tr>
                  <th className="py-3 pr-4">Shift Date</th>
                  <th className="py-3 px-4">Employee</th>
                  <th className="py-3 px-4">Shift</th>
                  <th className="py-3 px-4">Clock In / Out</th>
                  <th className="py-3 px-4">Distance Audit</th>
                  <th className="py-3 px-4">Status &amp; Anomalies</th>
                  <th className="py-3 px-4">Overtime</th>
                  <th className="py-3 pl-4 text-right">Actions</th>
                </tr>
              </thead>

              <tbody className="divide-y divide-border">
                {logs.length === 0 && (
                  <tr>
                    <td colSpan={8} className="py-8 text-center text-muted-foreground">
                      No scheduled shifts or attendance logs found for this date range.
                    </td>
                  </tr>
                )}

                {logs.map((row) => {
                  const isMissingOut = row.status === 'MISSING_CLOCK_OUT';
                  const isLate = row.punctuality === 'LATE';
                  const isManual = row.punchSource === 'ADMIN_MANUAL';

                  return (
                    <tr key={row.employeeShiftId} className={isMissingOut ? 'bg-red-50/40' : ''}>
                      <td className="py-3.5 pr-4 text-xs text-foreground">{row.shiftDate}</td>

                      <td className="py-3.5 px-4">
                        <div className="font-medium text-foreground">{row.employeeName}</div>
                        <div className="text-xs text-muted-foreground">{row.employeeCode}</div>
                      </td>

                      <td className="py-3.5 px-4">
                        <div className="font-medium text-foreground">{row.shiftName}</div>
                        <div className="text-xs text-muted-foreground">
                          {row.startTime.slice(0, 5)} – {row.endTime.slice(0, 5)}
                        </div>
                      </td>

                      <td className="py-3.5 px-4 text-xs">
                        <div>
                          In: {row.clockInFormatted} / Out: {row.clockOutFormatted}
                        </div>
                        {row.regularMinutes !== null && row.regularMinutes > 0 && (
                          <div className="text-muted-foreground mt-0.5">
                            {row.regularMinutes}m regular
                          </div>
                        )}
                      </td>

                      <td className="py-3.5 px-4 text-xs text-muted-foreground">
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
                          <span
                            className={cn(
                              'inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium',
                              isMissingOut
                                ? 'bg-red-100 text-red-700'
                                : row.status === 'CLOCKED_OUT'
                                  ? 'bg-emerald-50 text-emerald-700'
                                  : row.status === 'CLOCKED_IN'
                                    ? 'bg-indigo-50 text-indigo-700'
                                    : 'bg-slate-100 text-slate-600'
                            )}
                          >
                            {row.status ?? 'NOT_STARTED'}
                          </span>

                          {isLate && (
                            <span className="inline-flex items-center rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-700">
                              LATE (+{row.lateMinutes ?? 0}m)
                            </span>
                          )}

                          {isManual && (
                            <span className="inline-flex items-center rounded-full bg-purple-50 px-2 py-0.5 text-xs font-medium text-purple-700">
                              ADMIN_MANUAL
                            </span>
                          )}
                        </div>

                        {row.adminNote && (
                          <div className="mt-1 text-xs text-muted-foreground italic">
                            Note: {row.adminNote}
                          </div>
                        )}
                      </td>

                      <td className="py-3.5 px-4 text-xs">
                        {row.rawOvertimeMinutes && row.rawOvertimeMinutes > 0 ? (
                          <div className="space-y-1">
                            <div className="font-medium text-foreground">
                              Raw: {row.rawOvertimeMinutes}m
                              {row.overtimeStatus === 'APPROVED' &&
                                ` • Approved: ${row.approvedOvertimeMinutes ?? 0}m`}
                            </div>
                            <span
                              className={cn(
                                'inline-block rounded-full px-2 py-0.5 text-[11px] font-medium',
                                row.overtimeStatus === 'APPROVED'
                                  ? 'bg-emerald-50 text-emerald-700'
                                  : row.overtimeStatus === 'REJECTED'
                                    ? 'bg-red-50 text-red-700'
                                    : row.overtimeStatus === 'PENDING'
                                      ? 'bg-amber-50 text-amber-700'
                                      : 'bg-slate-100 text-slate-600'
                              )}
                            >
                              {row.overtimeStatus}
                            </span>

                            {row.logId && row.overtimeStatus === 'PENDING' && (
                              <div className="flex gap-1 pt-1">
                                <button
                                  type="button"
                                  disabled={busyKey !== null}
                                  onClick={() => handleReviewOvertime(row.logId!, 'APPROVED')}
                                  className="cursor-pointer rounded bg-emerald-600 px-2 py-0.5 text-[11px] font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
                                >
                                  Approve
                                </button>
                                <button
                                  type="button"
                                  disabled={busyKey !== null}
                                  onClick={() => handleReviewOvertime(row.logId!, 'REJECTED')}
                                  className="cursor-pointer rounded bg-red-600 px-2 py-0.5 text-[11px] font-medium text-white hover:bg-red-700 disabled:opacity-50"
                                >
                                  Reject
                                </button>
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </td>

                      <td className="py-3.5 pl-4 text-right">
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
                })}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      <dialog
        ref={dialogRef}
        className="m-auto w-full max-w-md rounded-2xl border border-border bg-card p-6 text-foreground shadow-xl backdrop:bg-black/60"
      >
        <div className="flex items-start justify-between mb-4">
          <div>
            <h2 className="text-lg font-semibold">Manual Attendance Override</h2>
            <p className="text-xs text-muted-foreground">
              {overrideTarget
                ? `${overrideTarget.employeeName} • ${overrideTarget.shiftDate}`
                : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={() => dialogRef.current?.close()}
            className="cursor-pointer rounded px-2 py-1 text-sm text-muted-foreground hover:bg-muted"
          >
            ✕
          </button>
        </div>

        <form onSubmit={handleOverrideSubmit} className="space-y-4">
          <div>
            <label htmlFor="overrideStatus" className="block text-xs font-medium text-foreground mb-1">
              Status
            </label>
            <select
              id="overrideStatus"
              value={overrideStatus}
              onChange={(e) => setOverrideStatus(e.target.value)}
              className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
            >
              <option value="CLOCKED_OUT">CLOCKED_OUT</option>
              <option value="CLOCKED_IN">CLOCKED_IN</option>
              <option value="MISSING_CLOCK_OUT">MISSING_CLOCK_OUT</option>
              <option value="EXCUSED">EXCUSED</option>
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="overrideClockIn"
                className="block text-xs font-medium text-foreground mb-1"
              >
                Clock In ({businessTz})
              </label>
              <input
                id="overrideClockIn"
                type="time"
                value={overrideClockIn}
                onChange={(e) => setOverrideClockIn(e.target.value)}
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
              />
            </div>

            <div>
              <label
                htmlFor="overrideClockOut"
                className="block text-xs font-medium text-foreground mb-1"
              >
                Clock Out ({businessTz})
              </label>
              <input
                id="overrideClockOut"
                type="time"
                value={overrideClockOut}
                onChange={(e) => setOverrideClockOut(e.target.value)}
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
              />
            </div>
          </div>

          <div>
            <label htmlFor="overrideNote" className="block text-xs font-medium text-foreground mb-1">
              Admin Note (Required for Audit Log)
            </label>
            <textarea
              id="overrideNote"
              rows={2}
              required
              value={overrideNote}
              onChange={(e) => setOverrideNote(e.target.value)}
              placeholder="e.g. Camera blocked / GPS signal lost at entrance"
              className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => dialogRef.current?.close()}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={busyKey === 'override'}>
              {busyKey === 'override' ? 'Saving...' : 'Save Override'}
            </Button>
          </div>
        </form>
      </dialog>
    </div>
  );
}

