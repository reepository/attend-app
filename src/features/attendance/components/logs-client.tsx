'use client';

import { Suspense, useMemo, useState, type FormEvent } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  flexRender,
  getCoreRowModel,
  useReactTable,
  type ColumnDef,
  type SortingState,
} from '@tanstack/react-table';
import {
  AlertCircle,
  AlertTriangle,
  Calendar,
  CalendarDays,
  Check,
  CheckCircle2,
  ClipboardList,
  Clock,
  Download,
  Hourglass,
  MapPin,
  MoreHorizontal,
  Pencil,
  Settings2,
  ShieldCheck,
  Timer,
  Users,
  XCircle,
} from 'lucide-react';
import {
  overrideAttendanceLog,
  reviewOvertime,
  reviewSpoofFlag,
} from '@/features/attendance/actions/attendance';
import { useTableStorageState } from '@/hooks/use-table-storage-state';
import { fetchApiJson } from '@/lib/api-client';
import { formatFullDate, formatShortDate } from '@/lib/date';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Banner, BannerDescription, BannerTitle } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { DataTable, type DataTableColumnToggle } from '@/components/ui/data-table';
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
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';

type AttendanceLogSortKey =
  | 'shiftDate'
  | 'employeeName'
  | 'shiftName'
  | 'clockInAt'
  | 'status'
  | 'rawOvertimeMinutes';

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
  matchConfidence: number | null;
  clockInAntispoofScore: number | null;
  clockInLivenessScore: number | null;
  clockOutAntispoofScore: number | null;
  clockOutLivenessScore: number | null;
  spoofReviewStatus: 'NONE' | 'FLAGGED' | 'APPROVED' | 'REJECTED' | null;
  punchSource: string | null;
  adminNote: string | null;
}

interface AttendanceLogsApiResponse {
  rows: AttendanceLogViewRow[];
  employees: { id: number; name: string; employeeCode: string }[];
  departments: string[];
  businessTz: string;
  todayStr: string;
  fromDate: string;
  toDate: string;
  page: number;
  pageSize: number;
  totalCount: number;
  totalPages: number;
  stats: {
    totalCount: number;
    completedCount: number;
    missingClockOutCount: number;
    pendingOvertimeCount: number;
  };
}

const COLUMN_LABELS: Record<string, string> = {
  shiftDate: 'Shift date',
  employeeName: 'Employee',
  shiftName: 'Shift',
  clockInAt: 'Clock in / out',
  distance: 'Distance audit',
  status: 'Status',
  rawOvertimeMinutes: 'Overtime',
  verification: 'Verification',
  actions: 'Actions',
};

const SORT_KEY_MAP: Record<string, AttendanceLogSortKey> = {
  shiftDate: 'shiftDate',
  employeeName: 'employeeName',
  shiftName: 'shiftName',
  clockInAt: 'clockInAt',
  status: 'status',
  rawOvertimeMinutes: 'rawOvertimeMinutes',
};

const DEFAULT_SORTING: SortingState = [{ id: 'shiftDate', desc: true }];
const VALID_SORT_IDS = Object.keys(SORT_KEY_MAP);
const VALID_HIDEABLE_COLUMNS = Object.keys(COLUMN_LABELS).filter(
  (id) => id !== 'employeeName' && id !== 'actions'
);

const STATUS_FILTER_OPTIONS: Record<string, string> = {
  ALL: 'All Statuses',
  CLOCKED_IN: 'CLOCKED_IN',
  CLOCKED_OUT: 'CLOCKED_OUT',
  MISSING_CLOCK_OUT: 'MISSING_CLOCK_OUT',
  EXCUSED: 'EXCUSED',
  FLAGGED_SPOOF: 'Flagged (Spoof review)',
};

const OVERRIDE_STATUS_OPTIONS: Record<string, string> = {
  CLOCKED_OUT: 'CLOCKED_OUT',
  CLOCKED_IN: 'CLOCKED_IN',
  MISSING_CLOCK_OUT: 'MISSING_CLOCK_OUT',
  EXCUSED: 'EXCUSED',
};

function LogsClientInner({ defaultDate, businessTz }: { defaultDate: string; businessTz: string }) {
  const qc = useQueryClient();

  const [fromDate, setFromDate] = useState(defaultDate);
  const [toDate, setToDate] = useState(defaultDate);
  const [employeeId, setEmployeeId] = useState('');
  const [departmentFilter, setDepartmentFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  const {
    page,
    pageSize,
    sorting,
    columnVisibility,
    searchInput,
    debouncedSearch,
    setSearchInput,
    setPage,
    setPageSize,
    onSortingChange,
    onColumnVisibilityChange,
  } = useTableStorageState({
    storageKey: 'attendance-app:table:logs',
    defaultPage: 1,
    defaultPageSize: 10,
    defaultSorting: DEFAULT_SORTING,
    validSortIds: VALID_SORT_IDS,
    validHideableColumnIds: VALID_HIDEABLE_COLUMNS,
  });

  const [feedback, setFeedback] = useState<{ text: string; isError: boolean } | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [pendingOvertime, setPendingOvertime] = useState<{
    row: AttendanceLogViewRow;
    decision: 'APPROVED' | 'REJECTED';
  } | null>(null);
  const [pendingSpoofReview, setPendingSpoofReview] = useState<{
    row: AttendanceLogViewRow;
    decision: 'APPROVED' | 'REJECTED';
  } | null>(null);

  const [overrideOpen, setOverrideOpen] = useState(false);
  const [overrideTarget, setOverrideTarget] = useState<AttendanceLogViewRow | null>(null);
  const [overrideStatus, setOverrideStatus] = useState('CLOCKED_OUT');
  const [overrideClockIn, setOverrideClockIn] = useState('');
  const [overrideClockOut, setOverrideClockOut] = useState('');
  const [overrideNote, setOverrideNote] = useState('');

  const activeSort = sorting[0];
  const sortBy: AttendanceLogSortKey =
    (activeSort ? SORT_KEY_MAP[activeSort.id] : undefined) ?? 'shiftDate';
  const sortDir: 'asc' | 'desc' = activeSort?.desc === false ? 'asc' : 'desc';

  const { data, isPending, isFetching, isError, error, refetch } = useQuery({
    queryKey: [
      'attendance-logs',
      {
        from: fromDate,
        to: toDate,
        status: statusFilter,
        employeeId,
        department: departmentFilter,
        page,
        pageSize,
        sortBy,
        sortDir,
        search: debouncedSearch,
      },
    ],
    queryFn: ({ signal }) =>
      fetchApiJson<AttendanceLogsApiResponse>(
        '/api/attendance/logs',
        {
          from: fromDate,
          to: toDate,
          status: statusFilter || undefined,
          employeeId: employeeId || undefined,
          department: departmentFilter || undefined,
          page,
          pageSize,
          sortBy,
          sortDir,
          search: debouncedSearch || undefined,
        },
        signal
      ),
    placeholderData: keepPreviousData,
  });

  const listData: AttendanceLogsApiResponse = data ?? {
    rows: [],
    employees: [],
    departments: [],
    businessTz,
    todayStr: defaultDate,
    fromDate,
    toDate,
    page,
    pageSize,
    totalCount: 0,
    totalPages: 1,
    stats: {
      totalCount: 0,
      completedCount: 0,
      missingClockOutCount: 0,
      pendingOvertimeCount: 0,
    },
  };

  const exportQuery = new URLSearchParams({
    from: fromDate,
    to: toDate,
    ...(statusFilter ? { status: statusFilter } : {}),
    ...(employeeId ? { employeeId } : {}),
    ...(departmentFilter ? { department: departmentFilter } : {}),
  }).toString();

  const departmentFilterItems = useMemo(
    () => ({
      ALL: 'All departments',
      ...Object.fromEntries(listData.departments.map((d) => [d, d])),
    }),
    [listData.departments]
  );

  const stats = [
    {
      label: 'Scheduled shifts',
      value: listData.stats.totalCount,
      icon: CalendarDays,
    },
    {
      label: 'Clocked out',
      value: listData.stats.completedCount,
      icon: CheckCircle2,
    },
    {
      label: 'Missing clock-out',
      value: listData.stats.missingClockOutCount,
      icon: AlertTriangle,
    },
    {
      label: 'Pending overtime',
      value: listData.stats.pendingOvertimeCount,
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

  const handleReviewSpoof = async (logId: number, decision: 'APPROVED' | 'REJECTED') => {
    setBusyKey(`spoof-${logId}`);
    setFeedback(null);
    const { error: actionError } = await reviewSpoofFlag(logId, decision);
    setBusyKey(null);

    if (actionError) {
      setFeedback({ text: actionError.message, isError: true });
      return;
    }

    setFeedback({
      text: `Verification ${decision === 'APPROVED' ? 'approved' : 'rejected'}.`,
      isError: false,
    });
    await qc.invalidateQueries({ queryKey: ['attendance-logs'] });
  };

  const columns = useMemo<ColumnDef<AttendanceLogViewRow>[]>(
    () => [
      {
        id: 'shiftDate',
        accessorKey: 'shiftDate',
        header: () => (
          <>
            <Calendar className="size-4 shrink-0" />
            <span>Shift date</span>
          </>
        ),
        cell: ({ row }) => (
          <span className="text-sm text-foreground tabular-nums">
            {formatShortDate(row.original.shiftDate)}
          </span>
        ),
      },
      {
        id: 'employeeName',
        accessorKey: 'employeeName',
        enableHiding: false,
        header: () => (
          <>
            <Users className="size-4 shrink-0" />
            <span>Employee</span>
          </>
        ),
        cell: ({ row }) => (
          <div className="min-w-0">
            <div className="truncate font-medium text-foreground">{row.original.employeeName}</div>
            <div className="text-xs text-muted-foreground">{row.original.employeeCode}</div>
          </div>
        ),
      },
      {
        id: 'shiftName',
        accessorKey: 'shiftName',
        header: () => (
          <>
            <Hourglass className="size-4 shrink-0" />
            <span>Shift</span>
          </>
        ),
        cell: ({ row }) => (
          <div className="min-w-0">
            <div className="truncate font-medium text-foreground">{row.original.shiftName}</div>
            <div className="text-xs text-muted-foreground tabular-nums">
              {row.original.startTime.slice(0, 5)} – {row.original.endTime.slice(0, 5)}
            </div>
          </div>
        ),
      },
      {
        id: 'clockInAt',
        accessorKey: 'clockInFormatted',
        header: () => (
          <>
            <Clock className="size-4 shrink-0" />
            <span>Clock in / out</span>
          </>
        ),
        cell: ({ row }) => (
          <div className="text-xs tabular-nums">
            <div className="text-foreground">
              {row.original.clockInFormatted} / {row.original.clockOutFormatted}
            </div>
            {row.original.regularMinutes !== null && row.original.regularMinutes > 0 && (
              <div className="text-muted-foreground">{row.original.regularMinutes}m regular</div>
            )}
          </div>
        ),
      },
      {
        id: 'distance',
        enableSorting: false,
        header: () => (
          <>
            <MapPin className="size-4 shrink-0" />
            <span>Distance</span>
          </>
        ),
        cell: ({ row }) => (
          <div className="text-xs text-muted-foreground tabular-nums">
            <div>
              In:{' '}
              {row.original.clockInDistanceMeters !== null
                ? `${Math.round(row.original.clockInDistanceMeters)}m`
                : '—'}
            </div>
            <div>
              Out:{' '}
              {row.original.clockOutDistanceMeters !== null
                ? `${Math.round(row.original.clockOutDistanceMeters)}m`
                : '—'}
            </div>
          </div>
        ),
      },
      {
        id: 'status',
        accessorKey: 'status',
        header: () => (
          <>
            <Check className="size-4 shrink-0" />
            <span>Status</span>
          </>
        ),
        cell: ({ row }) => {
          const item = row.original;
          const isMissingOut = item.status === 'MISSING_CLOCK_OUT';
          const isLate = item.punctuality === 'LATE';
          const isManual = item.punchSource === 'ADMIN_MANUAL';

          const statusVariant = isMissingOut
            ? 'destructive'
            : item.status === 'CLOCKED_OUT'
              ? 'default'
              : item.status === 'CLOCKED_IN'
                ? 'secondary'
                : 'outline';

          return (
            <div className="flex flex-col gap-1">
              <div className="flex flex-wrap gap-1">
                <Badge variant={statusVariant} className="capitalize">
                  {(item.status ?? 'NOT_STARTED').toLowerCase().replace(/_/g, ' ')}
                </Badge>
                {isLate && <Badge variant="destructive">Late +{item.lateMinutes ?? 0}m</Badge>}
                {isManual && <Badge variant="secondary">Manual</Badge>}
              </div>
              {item.adminNote && (
                <span className="line-clamp-1 text-xs italic text-muted-foreground">
                  {item.adminNote}
                </span>
              )}
            </div>
          );
        },
      },
      {
        id: 'rawOvertimeMinutes',
        accessorKey: 'rawOvertimeMinutes',
        header: () => (
          <>
            <Timer className="size-4 shrink-0" />
            <span>Overtime</span>
          </>
        ),
        cell: ({ row }) => {
          const item = row.original;
          if (!item.rawOvertimeMinutes || item.rawOvertimeMinutes <= 0) {
            return <span className="text-sm text-muted-foreground">—</span>;
          }

          const otVariant =
            item.overtimeStatus === 'APPROVED'
              ? 'default'
              : item.overtimeStatus === 'REJECTED'
                ? 'destructive'
                : item.overtimeStatus === 'PENDING'
                  ? 'secondary'
                  : 'outline';

          return (
            <div className="flex flex-col gap-1 text-xs">
              <span className="font-medium text-foreground tabular-nums">
                {item.rawOvertimeMinutes}m
                {item.overtimeStatus === 'APPROVED' &&
                  ` (${item.approvedOvertimeMinutes ?? 0}m ok)`}
              </span>
              <Badge variant={otVariant} className="w-fit capitalize">
                {(item.overtimeStatus ?? 'NONE').toLowerCase()}
              </Badge>
            </div>
          );
        },
      },
      {
        id: 'verification',
        enableSorting: false,
        header: () => (
          <>
            <ShieldCheck className="size-4 shrink-0" />
            <span>Verification</span>
          </>
        ),
        cell: ({ row }) => {
          const item = row.original;
          if (!item.logId) {
            return <span className="text-sm text-muted-foreground">—</span>;
          }
          if (item.punchSource === 'ADMIN_MANUAL') {
            return <Badge variant="outline">Manual</Badge>;
          }

          const realScores = [item.clockInAntispoofScore, item.clockOutAntispoofScore].filter(
            (v): v is number => v !== null && v !== undefined
          );
          const liveScores = [item.clockInLivenessScore, item.clockOutLivenessScore].filter(
            (v): v is number => v !== null && v !== undefined
          );

          const lowestReal = realScores.length > 0 ? Math.min(...realScores) : null;
          const lowestLive = liveScores.length > 0 ? Math.min(...liveScores) : null;
          const realPct = lowestReal !== null ? Math.round(lowestReal * 100) : null;
          const livePct = lowestLive !== null ? Math.round(lowestLive * 100) : null;
          const matchPct =
            item.matchConfidence !== null && item.matchConfidence !== undefined
              ? Math.round(item.matchConfidence * 100)
              : null;

          const review = item.spoofReviewStatus ?? 'NONE';
          const badgeVariant =
            review === 'FLAGGED' || review === 'REJECTED'
              ? 'destructive'
              : review === 'APPROVED'
                ? 'secondary'
                : 'outline';
          const badgeLabel =
            review === 'FLAGGED'
              ? `Flagged${realPct !== null ? ` · ${realPct}%` : ''}`
              : review === 'REJECTED'
                ? `Rejected${realPct !== null ? ` · ${realPct}%` : ''}`
                : review === 'APPROVED'
                  ? `Approved${realPct !== null ? ` · ${realPct}%` : ''}`
                  : realPct !== null
                    ? `Verified · ${realPct}%`
                    : 'Verified';

          return (
            <div className="space-y-0.5">
              <Badge variant={badgeVariant}>{badgeLabel}</Badge>
              {(matchPct !== null || livePct !== null) && (
                <div className="text-xs text-muted-foreground tabular-nums">
                  {matchPct !== null ? `Match ${matchPct}%` : ''}
                  {matchPct !== null && livePct !== null ? ' · ' : ''}
                  {livePct !== null ? `Live ${livePct}%` : ''}
                </div>
              )}
            </div>
          );
        },
      },
      {
        id: 'actions',
        enableSorting: false,
        header: () => (
          <>
            <Settings2 className="size-4 shrink-0" />
            <span>Actions</span>
          </>
        ),
        cell: ({ row }) => {
          const item = row.original;
          const hasPendingOt = Boolean(item.logId && item.overtimeStatus === 'PENDING');
          const hasFlaggedSpoof = Boolean(item.logId && item.spoofReviewStatus === 'FLAGGED');

          return (
            <div className="flex justify-end w-full">
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <Button
                      type="button"
                      variant="outline"
                      size="icon-sm"
                      aria-label={`Actions for ${item.employeeName}`}
                      disabled={busyKey !== null}
                    />
                  }
                >
                  <MoreHorizontal className="size-4" />
                </DropdownMenuTrigger>

                <DropdownMenuContent align="end" className="w-48">
                  <DropdownMenuItem onClick={() => openOverrideModal(item)}>
                    <Pencil className="size-4 text-muted-foreground" />
                    <span>Manual override</span>
                  </DropdownMenuItem>

                  {hasFlaggedSpoof && item.logId && (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        disabled={busyKey !== null}
                        onClick={() =>
                          setPendingSpoofReview({ row: item, decision: 'APPROVED' })
                        }
                      >
                        <CheckCircle2 className="size-4 text-emerald-600" />
                        <span>Approve verification</span>
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        disabled={busyKey !== null}
                        variant="destructive"
                        onClick={() =>
                          setPendingSpoofReview({ row: item, decision: 'REJECTED' })
                        }
                      >
                        <XCircle className="size-4" />
                        <span>Reject verification</span>
                      </DropdownMenuItem>
                    </>
                  )}

                  {hasPendingOt && item.logId && (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        disabled={busyKey !== null}
                        onClick={() =>
                          setPendingOvertime({ row: item, decision: 'APPROVED' })
                        }
                      >
                        <CheckCircle2 className="size-4 text-emerald-600" />
                        <span>Approve overtime</span>
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        disabled={busyKey !== null}
                        variant="destructive"
                        onClick={() =>
                          setPendingOvertime({ row: item, decision: 'REJECTED' })
                        }
                      >
                        <XCircle className="size-4" />
                        <span>Reject overtime</span>
                      </DropdownMenuItem>
                    </>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          );
        },
      },
    ],
    [busyKey]
  );

  const table = useReactTable({
    data: listData.rows,
    columns,
    state: {
      sorting,
      columnVisibility,
    },
    manualSorting: true,
    manualPagination: true,
    pageCount: listData.totalPages,
    onSortingChange,
    onColumnVisibilityChange,
    getCoreRowModel: getCoreRowModel(),
  });

  const columnToggles: DataTableColumnToggle[] = table.getAllLeafColumns().map((col) => ({
    id: col.id,
    label: COLUMN_LABELS[col.id] ?? col.id,
    visible: col.getIsVisible(),
    canHide: col.getCanHide(),
    onToggle: () => col.toggleVisibility(),
  }));

  const visibleColCount = table.getVisibleLeafColumns().length;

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
          <CardAction>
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
          <div
            className={`grid grid-cols-1 gap-3 sm:grid-cols-2 ${
              listData.departments.length > 0 ? 'lg:grid-cols-5' : 'lg:grid-cols-4'
            }`}
          >
            <div className="space-y-1.5">
              <Label htmlFor="logs-from">From shift date</Label>
              <DatePicker
                id="logs-from"
                value={fromDate}
                onChange={(next) => {
                  setFromDate(next);
                  if (toDate && next > toDate) setToDate(next);
                  setPage(1);
                }}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="logs-to">To shift date</Label>
              <DatePicker
                id="logs-to"
                value={toDate}
                onChange={(next) => {
                  setToDate(next);
                  setPage(1);
                }}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="logs-employee">Employee</Label>
              <Select
                items={{
                  ALL: 'All Employees',
                  ...Object.fromEntries(
                    listData.employees.map((emp) => [
                      String(emp.id),
                      `${emp.name} (${emp.employeeCode})`,
                    ])
                  ),
                }}
                value={employeeId || 'ALL'}
                onValueChange={(val) => {
                  setEmployeeId(!val || val === 'ALL' ? '' : val);
                  setPage(1);
                }}
              >
                <SelectTrigger id="logs-employee" className="h-9 w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    <SelectItem value="ALL">All Employees</SelectItem>
                    {listData.employees.map((emp) => (
                      <SelectItem key={emp.id} value={String(emp.id)}>
                        {emp.name} ({emp.employeeCode})
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </div>

            {listData.departments.length > 0 && (
              <div className="space-y-1.5">
                <Label htmlFor="logs-department">Department</Label>
                <Select
                  items={departmentFilterItems}
                  value={departmentFilter || 'ALL'}
                  onValueChange={(val) => {
                    setDepartmentFilter(!val || val === 'ALL' ? '' : val);
                    setPage(1);
                  }}
                >
                  <SelectTrigger id="logs-department" className="h-9 w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      <SelectItem value="ALL">All departments</SelectItem>
                      {listData.departments.map((dept) => (
                        <SelectItem key={dept} value={dept}>
                          {dept}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="logs-status">Status</Label>
              <Select
                items={STATUS_FILTER_OPTIONS}
                value={statusFilter || 'ALL'}
                onValueChange={(val) => {
                  setStatusFilter(!val || val === 'ALL' ? '' : val);
                  setPage(1);
                }}
              >
                <SelectTrigger id="logs-status" className="h-9 w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {Object.entries(STATUS_FILTER_OPTIONS).map(([val, label]) => (
                      <SelectItem key={val} value={val}>
                        {label}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div>
            <DataTable.Toolbar
              searchValue={searchInput}
              onSearchChange={setSearchInput}
              searchPlaceholder="Search by employee, ID, shift, or note"
              columns={columnToggles}
              isFetching={isFetching}
              onRefresh={() => void refetch()}
            />

            {feedback && (
              <Banner
                variant={feedback.isError ? 'destructive' : 'default'}
                onClose={() => setFeedback(null)}
                className="mb-3"
              >
                {feedback.isError ? (
                  <AlertCircle className="size-4" />
                ) : (
                  <CheckCircle2 className="size-4" />
                )}
                <BannerTitle>{feedback.isError ? 'Action failed' : 'Updated'}</BannerTitle>
                <BannerDescription>{feedback.text}</BannerDescription>
              </Banner>
            )}

            {isError && (
              <Alert variant="destructive" className="mb-3">
                <AlertCircle />
                <AlertTitle>Unable to load attendance logs</AlertTitle>
                <AlertDescription>
                  {error instanceof Error ? error.message : 'Failed to load attendance logs.'}
                </AlertDescription>
              </Alert>
            )}

            <DataTable>
              <DataTable.Header>
                {table.getHeaderGroups().map((headerGroup) => (
                  <DataTable.Row key={headerGroup.id}>
                    {headerGroup.headers.map((header) => (
                      <DataTable.Head
                        key={header.id}
                        className={header.id === 'actions' ? 'w-24 text-right' : undefined}
                        sortable={header.column.getCanSort()}
                        sortDirection={header.column.getIsSorted()}
                        onSort={header.column.getToggleSortingHandler()}
                      >
                        {header.isPlaceholder
                          ? null
                          : flexRender(header.column.columnDef.header, header.getContext())}
                      </DataTable.Head>
                    ))}
                  </DataTable.Row>
                ))}
              </DataTable.Header>

              <DataTable.Body>
                {isPending ? (
                  Array.from({ length: pageSize }).map((_, rowIdx) => (
                    <DataTable.Row key={`skeleton-${rowIdx}`}>
                      {table.getVisibleLeafColumns().map((col) => (
                        <DataTable.Data
                          key={`${rowIdx}-${col.id}`}
                          className={col.id === 'actions' ? 'w-24 text-right' : undefined}
                        >
                          <Skeleton className="h-4 w-full max-w-36" />
                        </DataTable.Data>
                      ))}
                    </DataTable.Row>
                  ))
                ) : table.getRowModel().rows.length === 0 ? (
                  <DataTable.Row>
                    <DataTable.Data
                      colSpan={visibleColCount}
                      className="justify-center p-0 hover:bg-transparent"
                    >
                      <Empty>
                        <EmptyHeader>
                          <EmptyMedia variant="icon">
                            <ClipboardList />
                          </EmptyMedia>
                          <EmptyTitle>
                            {debouncedSearch
                              ? 'No matching attendance logs'
                              : 'No attendance logs found'}
                          </EmptyTitle>
                          <EmptyDescription>
                            {debouncedSearch
                              ? `No logs matching "${debouncedSearch}" in this date range.`
                              : 'No scheduled shifts or attendance logs match the selected filters.'}
                          </EmptyDescription>
                        </EmptyHeader>
                      </Empty>
                    </DataTable.Data>
                  </DataTable.Row>
                ) : (
                  table.getRowModel().rows.map((row) => (
                    <DataTable.Row
                      key={row.original.employeeShiftId}
                      className={
                        row.original.status === 'MISSING_CLOCK_OUT' ? 'bg-destructive/5' : undefined
                      }
                    >
                      {row.getVisibleCells().map((cell) => (
                        <DataTable.Data
                          key={cell.id}
                          className={cell.column.id === 'actions' ? 'w-24 text-right' : undefined}
                        >
                          {flexRender(cell.column.columnDef.cell, cell.getContext())}
                        </DataTable.Data>
                      ))}
                    </DataTable.Row>
                  ))
                )}
              </DataTable.Body>
            </DataTable>

            <DataTable.Pagination
              page={listData.page}
              pageSize={listData.pageSize}
              totalCount={listData.totalCount}
              totalPages={listData.totalPages}
              isFetching={isFetching}
              onPageChange={setPage}
              onPageSizeChange={setPageSize}
            />
          </div>
        </CardContent>
      </Card>

      <Dialog open={overrideOpen} onOpenChange={setOverrideOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Manual attendance override</DialogTitle>
            <DialogDescription>
              {overrideTarget
                ? `${overrideTarget.employeeName} • ${formatFullDate(overrideTarget.shiftDate)}`
                : ''}
            </DialogDescription>
          </DialogHeader>

          <form id="overrideLogForm" onSubmit={handleOverrideSubmit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="overrideStatus">Status</Label>
              <Select
                items={OVERRIDE_STATUS_OPTIONS}
                value={overrideStatus}
                onValueChange={(val) => {
                  if (val) setOverrideStatus(val);
                }}
              >
                <SelectTrigger id="overrideStatus" className="h-9 w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {Object.entries(OVERRIDE_STATUS_OPTIONS).map(([val, label]) => (
                      <SelectItem key={val} value={val}>
                        {label}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label htmlFor="overrideClockIn">Clock In ({businessTz})</Label>
                <Input
                  id="overrideClockIn"
                  type="time"
                  value={overrideClockIn}
                  onChange={(e) => setOverrideClockIn(e.target.value)}
                  className="scheme-light dark:scheme-dark"
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="overrideClockOut">Clock Out ({businessTz})</Label>
                <Input
                  id="overrideClockOut"
                  type="time"
                  value={overrideClockOut}
                  onChange={(e) => setOverrideClockOut(e.target.value)}
                  className="scheme-light dark:scheme-dark"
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

      <ConfirmDialog
        open={pendingOvertime !== null}
        onOpenChange={(open) => {
          if (!open) setPendingOvertime(null);
        }}
        title={
          pendingOvertime?.decision === 'APPROVED' ? 'Approve overtime?' : 'Reject overtime?'
        }
        description={
          pendingOvertime
            ? pendingOvertime.decision === 'APPROVED'
              ? `Approve ${pendingOvertime.row.rawOvertimeMinutes ?? 0} minutes of overtime for ${pendingOvertime.row.employeeName} on ${formatFullDate(pendingOvertime.row.shiftDate)}? This decision is logged in the audit trail.`
              : `Reject ${pendingOvertime.row.rawOvertimeMinutes ?? 0} minutes of pending overtime for ${pendingOvertime.row.employeeName} on ${formatFullDate(pendingOvertime.row.shiftDate)}? This decision is logged in the audit trail.`
            : ''
        }
        confirmLabel={
          pendingOvertime?.decision === 'APPROVED' ? 'Approve overtime' : 'Reject overtime'
        }
        variant={pendingOvertime?.decision === 'REJECTED' ? 'destructive' : 'default'}
        pending={busyKey !== null}
        onConfirm={async () => {
          if (!pendingOvertime?.row.logId) return;
          const { row, decision } = pendingOvertime;
          setPendingOvertime(null);
          await handleReviewOvertime(row.logId!, decision);
        }}
      />

      <ConfirmDialog
        open={pendingSpoofReview !== null}
        onOpenChange={(open) => {
          if (!open) setPendingSpoofReview(null);
        }}
        title={
          pendingSpoofReview?.decision === 'APPROVED'
            ? 'Approve flagged verification?'
            : 'Reject flagged verification?'
        }
        description={
          pendingSpoofReview
            ? pendingSpoofReview.decision === 'APPROVED'
              ? `Mark ${pendingSpoofReview.row.employeeName}'s flagged punch on ${formatFullDate(pendingSpoofReview.row.shiftDate)} as legitimately verified? This decision is recorded in the audit log.`
              : `Mark ${pendingSpoofReview.row.employeeName}'s flagged punch on ${formatFullDate(pendingSpoofReview.row.shiftDate)} as rejected/invalid? This decision is recorded in the audit log.`
            : ''
        }
        confirmLabel={
          pendingSpoofReview?.decision === 'APPROVED'
            ? 'Approve verification'
            : 'Reject verification'
        }
        variant={pendingSpoofReview?.decision === 'REJECTED' ? 'destructive' : 'default'}
        pending={busyKey !== null}
        onConfirm={async () => {
          if (!pendingSpoofReview?.row.logId) return;
          const { row, decision } = pendingSpoofReview;
          setPendingSpoofReview(null);
          await handleReviewSpoof(row.logId!, decision);
        }}
      />
    </div>
  );
}

export function LogsClient({
  defaultDate,
  businessTz,
}: {
  defaultDate: string;
  businessTz: string;
}) {
  return (
    <Suspense fallback={null}>
      <LogsClientInner defaultDate={defaultDate} businessTz={businessTz} />
    </Suspense>
  );
}
