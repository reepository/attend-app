'use client';

import { Suspense, useMemo, useState } from 'react';
import moment from 'moment';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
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
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  FileSpreadsheet,
  Home,
  MapPin,
  Timer,
  Users,
} from 'lucide-react';
import type {
  MonthlyPayrollResponse,
  PayrollEmployeeRow,
  PayrollSortKey,
} from '@/features/attendance/services/payroll-summary';
import { useTableStorageState } from '@/hooks/use-table-storage-state';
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
import { DataTable, type DataTableColumnToggle } from '@/components/ui/data-table';
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';

const COLUMN_LABELS: Record<string, string> = {
  employeeName: 'Employee',
  presentDays: 'Attendance',
  workMode: 'Work mode',
  totalLateMinutes: 'Late',
  totalRegularMinutes: 'Regular hours',
  totalApprovedOvertimeMinutes: 'Overtime',
};

const SORT_KEY_MAP: Record<string, PayrollSortKey> = {
  employeeName: 'employeeName',
  presentDays: 'presentDays',
  totalLateMinutes: 'totalLateMinutes',
  totalRegularMinutes: 'totalRegularMinutes',
  totalApprovedOvertimeMinutes: 'totalApprovedOvertimeMinutes',
};

const DEFAULT_SORTING: SortingState = [{ id: 'employeeName', desc: false }];
const VALID_SORT_IDS = Object.keys(SORT_KEY_MAP);
const VALID_HIDEABLE_COLUMNS = Object.keys(COLUMN_LABELS).filter((id) => id !== 'employeeName');

function formatDuration(minutes: number): string {
  if (minutes <= 0) return '0h 0m';
  const hrs = Math.floor(minutes / 60);
  const mins = minutes % 60;
  return `${hrs}h ${mins}m`;
}

function PayrollSummaryClientInner({ defaultMonth }: { defaultMonth: string }) {
  const [month, setMonth] = useState(defaultMonth);
  const [departmentFilter, setDepartmentFilter] = useState('');

  const {
    sorting,
    columnVisibility,
    searchInput,
    debouncedSearch,
    setSearchInput,
    onSortingChange,
    onColumnVisibilityChange,
  } = useTableStorageState({
    storageKey: 'attendance-app:table:payroll',
    defaultPage: 1,
    defaultPageSize: 50,
    defaultSorting: DEFAULT_SORTING,
    validSortIds: VALID_SORT_IDS,
    validHideableColumnIds: VALID_HIDEABLE_COLUMNS,
  });

  const activeSort = sorting[0];
  const sortBy: PayrollSortKey =
    (activeSort ? SORT_KEY_MAP[activeSort.id] : undefined) ?? 'employeeName';
  const sortDir: 'asc' | 'desc' = activeSort?.desc ? 'desc' : 'asc';

  const { data, isPending, isFetching, isError, error, refetch } = useQuery({
    queryKey: [
      'monthly-payroll',
      { month, department: departmentFilter, sortBy, sortDir, search: debouncedSearch },
    ],
    queryFn: ({ signal }) =>
      fetchApiJson<MonthlyPayrollResponse>(
        '/api/attendance/payroll',
        { month, department: departmentFilter, sortBy, sortDir, search: debouncedSearch },
        signal
      ),
    placeholderData: keepPreviousData,
  });

  const summary: MonthlyPayrollResponse = data ?? {
    month,
    monthLabel: moment(`${month}-01`, 'YYYY-MM-DD', true).format('MMMM YYYY'),
    startDate: `${month}-01`,
    endDate: `${month}-01`,
    departments: [],
    rows: [],
    stats: {
      employeesScheduled: 0,
      totalRegularMinutes: 0,
      totalApprovedOvertimeMinutes: 0,
      totalLateCount: 0,
      totalAbsentDays: 0,
    },
  };

  const departmentItems = useMemo(
    () => ({
      ALL: 'All departments',
      ...Object.fromEntries(summary.departments.map((d) => [d, d])),
    }),
    [summary.departments]
  );

  const shiftMonth = (delta: number) => {
    setMonth((prev) =>
      moment(`${prev}-01`, 'YYYY-MM-DD', true).add(delta, 'months').format('YYYY-MM')
    );
  };

  const isCurrentMonth = month === defaultMonth;
  const exportHref = `/api/attendance/payroll.csv?month=${encodeURIComponent(month)}${
    departmentFilter ? `&department=${encodeURIComponent(departmentFilter)}` : ''
  }`;

  const columns = useMemo<ColumnDef<PayrollEmployeeRow>[]>(
    () => [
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
            <div className="text-xs text-muted-foreground tabular-nums">
              {row.original.employeeCode}
              {row.original.department ? ` · ${row.original.department}` : ''}
            </div>
          </div>
        ),
      },
      {
        id: 'presentDays',
        accessorKey: 'presentDays',
        header: () => (
          <>
            <CalendarDays className="size-4 shrink-0" />
            <span>Attendance</span>
          </>
        ),
        cell: ({ row }) => {
          const r = row.original;
          return (
            <div className="space-y-1">
              <div className="text-sm font-medium text-foreground tabular-nums">
                {r.presentDays} / {r.scheduledDays}{' '}
                <span className="font-normal text-muted-foreground">days</span>
              </div>
              <div className="flex flex-wrap items-center gap-1">
                {r.absentDays > 0 && (
                  <Badge variant="destructive" className="text-xs">
                    {r.absentDays} absent
                  </Badge>
                )}
                {r.missingClockOutDays > 0 && (
                  <Badge variant="destructive" className="text-xs">
                    {r.missingClockOutDays} missing out
                  </Badge>
                )}
                {r.excusedDays > 0 && (
                  <Badge variant="secondary" className="text-xs">
                    {r.excusedDays} excused
                  </Badge>
                )}
                {r.flaggedSpoofCount > 0 && (
                  <Badge variant="destructive" className="text-xs">
                    {r.flaggedSpoofCount} flagged
                  </Badge>
                )}
              </div>
            </div>
          );
        },
      },
      {
        id: 'workMode',
        enableSorting: false,
        header: () => (
          <>
            <MapPin className="size-4 shrink-0" />
            <span>Work mode</span>
          </>
        ),
        cell: ({ row }) => {
          const r = row.original;
          if (r.scheduledDays === 0) {
            return <span className="text-sm text-muted-foreground">—</span>;
          }
          return (
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground tabular-nums">
              <span className="inline-flex items-center gap-1">
                <MapPin className="size-3.5" />
                {r.officeDays} office
              </span>
              <span className="inline-flex items-center gap-1">
                <Home className="size-3.5" />
                {r.wfhDays} WFH
              </span>
            </div>
          );
        },
      },
      {
        id: 'totalLateMinutes',
        accessorKey: 'totalLateMinutes',
        header: () => (
          <>
            <AlertTriangle className="size-4 shrink-0" />
            <span>Late</span>
          </>
        ),
        cell: ({ row }) => {
          const r = row.original;
          if (r.lateCount === 0) {
            return <span className="text-sm text-muted-foreground">0</span>;
          }
          return (
            <div className="tabular-nums">
              <div className="text-sm font-medium text-foreground">
                {r.lateCount} {r.lateCount === 1 ? 'time' : 'times'}
              </div>
              <div className="text-xs text-muted-foreground">{r.totalLateMinutes} mins total</div>
            </div>
          );
        },
      },
      {
        id: 'totalRegularMinutes',
        accessorKey: 'totalRegularMinutes',
        header: () => (
          <>
            <Clock className="size-4 shrink-0" />
            <span>Regular hours</span>
          </>
        ),
        cell: ({ row }) => (
          <span className="text-sm font-medium text-foreground tabular-nums">
            {formatDuration(row.original.totalRegularMinutes)}
          </span>
        ),
      },
      {
        id: 'totalApprovedOvertimeMinutes',
        accessorKey: 'totalApprovedOvertimeMinutes',
        header: () => (
          <>
            <Timer className="size-4 shrink-0" />
            <span>Overtime</span>
          </>
        ),
        cell: ({ row }) => {
          const r = row.original;
          return (
            <div className="space-y-0.5 tabular-nums">
              <div className="text-sm font-medium text-foreground">
                {formatDuration(r.totalApprovedOvertimeMinutes)}
              </div>
              {r.pendingOvertimeMinutes > 0 && (
                <Badge variant="outline" className="text-xs">
                  +{formatDuration(r.pendingOvertimeMinutes)} pending
                </Badge>
              )}
            </div>
          );
        },
      },
    ],
    []
  );

  const table = useReactTable({
    data: summary.rows,
    columns,
    state: { sorting, columnVisibility },
    manualSorting: true,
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

  const stats = [
    {
      label: 'Scheduled employees',
      value: String(summary.stats.employeesScheduled),
      icon: Users,
    },
    {
      label: 'Total regular hours',
      value: formatDuration(summary.stats.totalRegularMinutes),
      icon: Clock,
    },
    {
      label: 'Approved overtime',
      value: formatDuration(summary.stats.totalApprovedOvertimeMinutes),
      icon: Timer,
    },
    {
      label: 'Late / absent',
      value: `${summary.stats.totalLateCount} / ${summary.stats.totalAbsentDays}`,
      icon: AlertTriangle,
    },
  ];

  return (
    <div className="flex min-w-0 flex-col gap-5 p-5">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {stats.map((stat) => {
          const Icon = stat.icon;
          return (
            <Card key={stat.label}>
              <CardHeader>
                <CardDescription>{stat.label}</CardDescription>
                {isPending ? (
                  <Skeleton className="h-9 w-16" />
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
          <CardTitle>Monthly payroll &amp; timesheet summary</CardTitle>
          <CardDescription>
            Per-employee attendance rollup for {summary.monthLabel} ready for payroll export.
          </CardDescription>
          <CardAction>
            <Button
              size="sm"
              nativeButton={false}
              render={<a href={exportHref} />}
            >
              <Download className="size-4" />
              <span>Export CSV</span>
            </Button>
          </CardAction>
        </CardHeader>

        <CardContent className="space-y-4">
          <DataTable.Toolbar
            searchValue={searchInput}
            onSearchChange={setSearchInput}
            searchPlaceholder="Search employee by name or ID"
            columns={columnToggles}
            isFetching={isFetching}
            onRefresh={() => void refetch()}
            rightSlot={
              <div className="flex flex-wrap items-center gap-2">
                {summary.departments.length > 0 && (
                  <Select
                    items={departmentItems}
                    value={departmentFilter || 'ALL'}
                    onValueChange={(val) =>
                      setDepartmentFilter(!val || val === 'ALL' ? '' : val)
                    }
                  >
                    <SelectTrigger className="h-9 w-40" aria-label="Filter by department">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        <SelectItem value="ALL">All departments</SelectItem>
                        {summary.departments.map((d) => (
                          <SelectItem key={d} value={d}>
                            {d}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                )}

                <div className="flex items-center gap-2">
                  <div className="flex h-9 items-center text-base font-medium text-foreground tabular-nums">
                    <span>{summary.monthLabel}</span>
                  </div>

                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    className="h-9 w-9"
                    onClick={() => shiftMonth(-1)}
                    aria-label="Previous month"
                  >
                    <ChevronLeft className="size-4" />
                  </Button>

                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    className="h-9 w-9"
                    onClick={() => shiftMonth(1)}
                    aria-label="Next month"
                  >
                    <ChevronRight className="size-4" />
                  </Button>
                </div>

                <Button
                  type="button"
                  variant="outline"
                  className="h-9"
                  disabled={isCurrentMonth}
                  onClick={() => setMonth(defaultMonth)}
                >
                  This month
                </Button>
              </div>
            }
          />

          {isError && (
            <Alert variant="destructive">
              <AlertCircle className="size-4" />
              <AlertTitle>Unable to load payroll summary</AlertTitle>
              <AlertDescription>
                {error instanceof Error ? error.message : 'Failed to load payroll summary.'}
              </AlertDescription>
            </Alert>
          )}

          <DataTable>
            <DataTable.Header>
              {table.getHeaderGroups().map((hg) => (
                <DataTable.Row key={hg.id}>
                  {hg.headers.map((header) => (
                    <DataTable.Head
                      key={header.id}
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
                Array.from({ length: 5 }).map((_, idx) => (
                  <DataTable.Row key={`skeleton-${idx}`}>
                    {table.getVisibleLeafColumns().map((col) => (
                      <DataTable.Data key={`${idx}-${col.id}`}>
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
                          <FileSpreadsheet />
                        </EmptyMedia>
                        <EmptyTitle>No employees found</EmptyTitle>
                        <EmptyDescription>
                          {debouncedSearch
                            ? `No employees matching "${debouncedSearch}" were found.`
                            : 'Add employees and assign shifts to generate monthly payroll summaries.'}
                        </EmptyDescription>
                      </EmptyHeader>
                    </Empty>
                  </DataTable.Data>
                </DataTable.Row>
              ) : (
                table.getRowModel().rows.map((row) => (
                  <DataTable.Row key={row.original.employeeId}>
                    {row.getVisibleCells().map((cell) => (
                      <DataTable.Data key={cell.id}>
                        {flexRender(cell.column.columnDef.cell, cell.getContext())}
                      </DataTable.Data>
                    ))}
                  </DataTable.Row>
                ))
              )}
            </DataTable.Body>
          </DataTable>
        </CardContent>
      </Card>
    </div>
  );
}

export function PayrollSummaryClient({ defaultMonth }: { defaultMonth: string }) {
  return (
    <Suspense fallback={null}>
      <PayrollSummaryClientInner defaultMonth={defaultMonth} />
    </Suspense>
  );
}

