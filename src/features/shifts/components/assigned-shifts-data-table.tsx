'use client';

import { Suspense, useCallback, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  keepPreviousData,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import {
  deleteEmployeeShift,
  updateEmployeeShiftLocation,
} from '@/features/shifts/actions/shifts';
import { fetchApiJson } from '@/lib/api-client';
import { formatFullDate, formatShortDate } from '@/lib/date';
import {
  flexRender,
  getCoreRowModel,
  useReactTable,
  type ColumnDef,
  type SortingState,
} from '@tanstack/react-table';
import { useTableStorageState } from '@/hooks/use-table-storage-state';
import {
  AlertCircle,
  Calendar,
  CalendarX2,
  Check,
  CheckCircle2,
  Clock,
  Home,
  Hourglass,
  IdCard,
  MapPin,
  MoreHorizontal,
  RotateCcw,
  Settings2,
  Timer,
  Trash2,
  Users,
} from 'lucide-react';
import type {
  AssignedShiftRow,
  AssignedShiftsResponse,
  AssignedShiftSortKey,
} from '@/features/shifts/services/shifts-directory';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Banner, BannerDescription, BannerTitle } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { DataTable, type DataTableColumnToggle } from '@/components/ui/data-table';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import { Skeleton } from '@/components/ui/skeleton';

const COLUMN_LABELS: Record<string, string> = {
  shiftDate: 'Shift date',
  employeeName: 'Employee',
  employeeCode: 'Employee ID',
  shiftName: 'Shift',
  shiftHour: 'Shift hour',
  locationPolicy: 'Location',
  allowOvertime: 'Overtime',
  attendanceStatus: 'Attendance',
  actions: 'Actions',
};

const SORT_KEY_MAP: Record<string, AssignedShiftSortKey> = {
  shiftDate: 'shiftDate',
  employeeName: 'employeeName',
  employeeCode: 'employeeCode',
  shiftName: 'shiftName',
  shiftHour: 'startTime',
  allowOvertime: 'allowOvertime',
  attendanceStatus: 'attendanceStatus',
};

const DEFAULT_SORTING: SortingState = [{ id: 'shiftDate', desc: true }];
const VALID_SORT_IDS = Object.keys(SORT_KEY_MAP);
const VALID_HIDEABLE_COLUMNS = Object.keys(COLUMN_LABELS).filter(
  (id) => id !== 'shiftDate' && id !== 'actions'
);

function AssignedShiftsDataTableInner({
  initialData,
}: {
  initialData?: AssignedShiftsResponse;
}) {
  const qc = useQueryClient();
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
    storageKey: 'attendance-app:table:assigned-shifts',
    defaultPage: initialData?.page ?? 1,
    defaultPageSize: initialData?.pageSize ?? 10,
    defaultSorting: DEFAULT_SORTING,
    validSortIds: VALID_SORT_IDS,
    validHideableColumnIds: VALID_HIDEABLE_COLUMNS,
  });
  const [busyId, setBusyId] = useState<number | null>(null);
  const [pendingDelete, setPendingDelete] = useState<AssignedShiftRow | null>(null);
  const [actionBanner, setActionBanner] = useState<{
    text: string;
    isError?: boolean;
  } | null>(null);

  const activeSort = sorting[0];
  const sortBy: AssignedShiftSortKey =
    (activeSort ? SORT_KEY_MAP[activeSort.id] : undefined) ?? 'shiftDate';
  const sortDir: 'asc' | 'desc' = activeSort?.desc ? 'desc' : 'asc';

  const isInitialQuery =
    Boolean(initialData) &&
    page === initialData?.page &&
    pageSize === initialData?.pageSize &&
    sortBy === 'shiftDate' &&
    sortDir === 'desc' &&
    debouncedSearch === '';

  const { data, isPending, isFetching, isError, error, refetch } = useQuery({
    queryKey: [
      'assigned-shifts',
      { page, pageSize, sortBy, sortDir, search: debouncedSearch },
    ],
    queryFn: ({ signal }) =>
      fetchApiJson<AssignedShiftsResponse>(
        '/api/shifts/assigned',
        { page, pageSize, sortBy, sortDir, search: debouncedSearch },
        signal
      ),
    initialData: isInitialQuery ? initialData : undefined,
    placeholderData: keepPreviousData,
  });

  const listData: AssignedShiftsResponse = data ??
    initialData ?? {
      rows: [],
      page,
      pageSize,
      totalCount: 0,
      totalPages: 1,
    };

  const handleUpdateLocation = useCallback(
    async (item: AssignedShiftRow, override: 'OFFICE' | 'REMOTE' | null) => {
      setBusyId(item.id);
      setActionBanner(null);
      const res = await updateEmployeeShiftLocation(item.id, override);
      setBusyId(null);
      if (res.error) {
        setActionBanner({ text: res.error.message, isError: true });
        return;
      }
      const label =
        override === 'REMOTE'
          ? 'WFH / Offsite allowed'
          : override === 'OFFICE'
            ? 'Office required'
            : 'Employee default';
      setActionBanner({
        text: `Set ${item.employeeName}'s shift on ${formatFullDate(item.shiftDate)} to ${label}.`,
      });
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['assigned-shifts'] }),
        qc.invalidateQueries({ queryKey: ['today-roster'] }),
      ]);
    },
    [qc]
  );

  const handleDeleteAssignment = async (item: AssignedShiftRow) => {
    setBusyId(item.id);
    setActionBanner(null);
    const res = await deleteEmployeeShift(item.id);
    setBusyId(null);
    if (res.error) {
      setActionBanner({ text: res.error.message, isError: true });
      return;
    }
    setActionBanner({
      text: `Removed ${item.shiftName} on ${formatFullDate(item.shiftDate)} for ${item.employeeName}.`,
    });
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['assigned-shifts'] }),
      qc.invalidateQueries({ queryKey: ['shift-stats'] }),
      qc.invalidateQueries({ queryKey: ['today-roster'] }),
      qc.invalidateQueries({ queryKey: ['dashboard-stats'] }),
    ]);
  };

  const columns = useMemo<ColumnDef<AssignedShiftRow>[]>(
    () => [
      {
        id: 'shiftDate',
        accessorKey: 'shiftDate',
        enableHiding: false,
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
        header: () => (
          <>
            <Users className="size-4 shrink-0" />
            <span>Employee</span>
          </>
        ),
        cell: ({ row }) => (
          <span className="text-foreground truncate">
            {row.original.employeeName}
          </span>
        ),
      },
      {
        id: 'employeeCode',
        accessorKey: 'employeeCode',
        header: () => (
          <>
            <IdCard className="size-4 shrink-0" />
            <span>Employee ID</span>
          </>
        ),
        cell: ({ row }) => (
          <span className="text-sm text-muted-foreground">
            {row.original.employeeCode}
          </span>
        ),
      },
      {
        id: 'shiftName',
        accessorKey: 'shiftName',
        header: () => (
          <>
            <Hourglass className="size-3.5 shrink-0" />
            <span>Shift</span>
          </>
        ),
        cell: ({ row }) => (
          <span className="text-sm text-foreground">{row.original.shiftName}</span>
        ),
      },
      {
        id: 'shiftHour',
        accessorKey: 'shiftHour',
        header: () => (
          <>
            <Clock className="size-3.5 shrink-0" />
            <span>Shift hour</span>
          </>
        ),
        cell: ({ row }) => (
          <div className="flex flex-wrap items-center gap-1.5 text-sm text-foreground">
            <span>{row.original.shiftHour}</span>
            {row.original.crossesMidnight && (
              <Badge variant="secondary">+1d overnight</Badge>
            )}
          </div>
        ),
      },
      {
        id: 'locationPolicy',
        enableSorting: false,
        header: () => (
          <>
            <MapPin className="size-4 shrink-0" />
            <span>Location</span>
          </>
        ),
        cell: ({ row }) => {
          const { effectiveAllowOffsite, locationOverride } = row.original;
          const isOverride = locationOverride !== null;
          return effectiveAllowOffsite ? (
            <Badge variant="secondary">
              {isOverride ? 'WFH (Override)' : 'WFH / Offsite'}
            </Badge>
          ) : (
            <Badge variant="outline">
              {isOverride ? 'Office (Override)' : 'Office'}
            </Badge>
          );
        },
      },
      {
        id: 'allowOvertime',
        accessorKey: 'allowOvertime',
        header: () => (
          <>
            <Timer className="size-4 shrink-0" />
            <span>Overtime</span>
          </>
        ),
        cell: ({ row }) =>
          row.original.allowOvertime ? (
            <span className="text-sm text-muted-foreground">
              Up to {row.original.maxOvertimeMinutes}m
            </span>
          ) : (
            <Badge variant="outline">Disabled</Badge>
          ),
      },
      {
        id: 'attendanceStatus',
        accessorKey: 'attendanceStatus',
        header: () => (
          <>
            <Check className="size-4 shrink-0" />
            <span>Attendance</span>
          </>
        ),
        cell: ({ row }) => {
          const status = row.original.attendanceStatus;
          const variant =
            status === 'CLOCKED_OUT'
              ? 'default'
              : status === 'CLOCKED_IN'
                ? 'secondary'
                : status === 'MISSING_CLOCK_OUT'
                  ? 'destructive'
                  : 'outline';

          return (
            <Badge variant={variant} className="capitalize">
              {status.toLowerCase().replace(/_/g, ' ')}
            </Badge>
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
          const isBusy = busyId === item.id;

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
                      disabled={isBusy}
                    />
                  }
                >
                  <MoreHorizontal className="size-4" />
                </DropdownMenuTrigger>

                <DropdownMenuContent align="end" className="w-52">
                  <DropdownMenuItem
                    disabled={isBusy}
                    onClick={() => void handleUpdateLocation(item, 'REMOTE')}
                    className="justify-between"
                  >
                    <span className="flex items-center gap-2">
                      <Home className="size-4 text-muted-foreground" />
                      <span>Allow WFH / offsite</span>
                    </span>
                    {item.locationOverride === 'REMOTE' && (
                      <Check className="size-4 text-emerald-600" />
                    )}
                  </DropdownMenuItem>

                  <DropdownMenuItem
                    disabled={isBusy}
                    onClick={() => void handleUpdateLocation(item, 'OFFICE')}
                    className="justify-between"
                  >
                    <span className="flex items-center gap-2">
                      <MapPin className="size-4 text-muted-foreground" />
                      <span>Require office</span>
                    </span>
                    {item.locationOverride === 'OFFICE' && (
                      <Check className="size-4 text-emerald-600" />
                    )}
                  </DropdownMenuItem>

                  {item.locationOverride !== null && (
                    <DropdownMenuItem
                      disabled={isBusy}
                      onClick={() => void handleUpdateLocation(item, null)}
                    >
                      <RotateCcw className="size-4 text-muted-foreground" />
                      <span>Use employee default</span>
                    </DropdownMenuItem>
                  )}

                  <DropdownMenuSeparator />

                  <DropdownMenuItem
                    disabled={isBusy}
                    variant="destructive"
                    onClick={() => setPendingDelete(item)}
                  >
                    <Trash2 className="size-4" />
                    <span>Remove shift</span>
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          );
        },
      },
    ],
    [busyId, handleUpdateLocation]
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

  const columnToggles: DataTableColumnToggle[] = table
    .getAllLeafColumns()
    .map((col) => ({
      id: col.id,
      label: COLUMN_LABELS[col.id] ?? col.id,
      visible: col.getIsVisible(),
      canHide: col.getCanHide(),
      onToggle: () => col.toggleVisibility(),
    }));

  const visibleColCount = table.getVisibleLeafColumns().length;

  return (
    <div>
      <DataTable.Toolbar
        searchValue={searchInput}
        onSearchChange={setSearchInput}
        searchPlaceholder="Search by employee, ID, shift, or date"
        columns={columnToggles}
        isFetching={isFetching}
        onRefresh={() => void refetch()}
      />

      {actionBanner && (
        <Banner
          variant={actionBanner.isError ? 'destructive' : 'default'}
          onClose={() => setActionBanner(null)}
          className="mb-3"
        >
          {actionBanner.isError ? (
            <AlertCircle className="size-4" />
          ) : (
            <CheckCircle2 className="size-4" />
          )}
          <BannerTitle>{actionBanner.isError ? 'Action failed' : 'Updated'}</BannerTitle>
          <BannerDescription>{actionBanner.text}</BannerDescription>
        </Banner>
      )}

      {isError && (
        <Alert variant="destructive" className="mb-3">
          <AlertCircle />
          <AlertTitle>Unable to load scheduled shifts</AlertTitle>
          <AlertDescription>
            {error instanceof Error
              ? error.message
              : 'Failed to load scheduled shifts.'}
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
                  className={
                    header.id === 'actions' ? 'w-24 text-right' : undefined
                  }
                  sortable={header.column.getCanSort()}
                  sortDirection={header.column.getIsSorted()}
                  onSort={header.column.getToggleSortingHandler()}
                >
                  {header.isPlaceholder
                    ? null
                    : flexRender(
                        header.column.columnDef.header,
                        header.getContext()
                      )}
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
                    className={
                      col.id === 'actions' ? 'w-24 text-right' : undefined
                    }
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
                      <CalendarX2 />
                    </EmptyMedia>
                    <EmptyTitle>
                      {debouncedSearch ? 'No matching shifts' : 'No shifts scheduled yet'}
                    </EmptyTitle>
                    <EmptyDescription>
                      {debouncedSearch
                        ? `No scheduled shifts matching "${debouncedSearch}" were found.`
                        : 'Assign a shift template to employees to populate the schedule.'}
                    </EmptyDescription>
                  </EmptyHeader>
                  {!debouncedSearch && (
                    <EmptyContent>
                      <Button
                        variant="outline"
                        nativeButton={false}
                        render={<Link href="/admin/shifts/assign" />}
                      >
                        Assign shift
                      </Button>
                    </EmptyContent>
                  )}
                </Empty>
              </DataTable.Data>
            </DataTable.Row>
          ) : (
            table.getRowModel().rows.map((row) => (
              <DataTable.Row key={row.original.id}>
                {row.getVisibleCells().map((cell) => (
                  <DataTable.Data
                    key={cell.id}
                    className={
                      cell.column.id === 'actions'
                        ? 'w-24 text-right'
                        : undefined
                    }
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

      <ConfirmDialog
        open={pendingDelete !== null}
        onOpenChange={(open) => {
          if (!open) setPendingDelete(null);
        }}
        title="Remove scheduled shift?"
        description={
          pendingDelete
            ? `This permanently deletes ${pendingDelete.employeeName}'s ${pendingDelete.shiftName} assignment on ${formatFullDate(pendingDelete.shiftDate)} and any linked attendance record.`
            : ''
        }
        confirmLabel="Remove shift"
        variant="destructive"
        pending={busyId !== null}
        onConfirm={async () => {
          if (!pendingDelete) return;
          const target = pendingDelete;
          setPendingDelete(null);
          await handleDeleteAssignment(target);
        }}
      />
    </div>
  );
}

export default function AssignedShiftsDataTable({
  initialData,
}: {
  initialData?: AssignedShiftsResponse;
}) {
  return (
    <Suspense fallback={null}>
      <AssignedShiftsDataTableInner initialData={initialData} />
    </Suspense>
  );
}

