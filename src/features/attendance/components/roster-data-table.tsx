'use client';

import { Suspense, useMemo } from 'react';
import Link from 'next/link';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { fetchApiJson } from '@/lib/api-client';
import { formatFullDate } from '@/lib/date';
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
  ArrowLeftRight,
  CalendarX2,
  Check,
  Clock,
  Hourglass,
  IdCard,
  Target,
  Users,
} from 'lucide-react';
import type { RosterResponse, RosterRow, RosterSortKey } from '@/features/attendance/services/roster';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DataTable, type DataTableColumnToggle } from '@/components/ui/data-table';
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
  employeeName: 'Employee',
  employeeCode: 'Employee ID',
  shiftName: 'Shift',
  shiftHour: 'Shift hour',
  status: 'Status',
  punctuality: 'Punctuality',
  clockInAt: 'Clock In / Out',
};

const SORT_KEY_MAP: Record<string, RosterSortKey> = {
  employeeName: 'employeeName',
  employeeCode: 'employeeCode',
  shiftName: 'shiftName',
  shiftHour: 'startTime',
  status: 'status',
  punctuality: 'punctuality',
  clockInAt: 'clockInAt',
};

const DEFAULT_SORTING: SortingState = [{ id: 'shiftHour', desc: false }];
const VALID_SORT_IDS = Object.keys(SORT_KEY_MAP);
const VALID_HIDEABLE_COLUMNS = Object.keys(COLUMN_LABELS).filter((id) => id !== 'employeeName');

function RosterDataTableInner({ initialData }: { initialData?: RosterResponse }) {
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
    storageKey: 'attendance-app:table:roster',
    defaultPage: initialData?.page ?? 1,
    defaultPageSize: initialData?.pageSize ?? 10,
    defaultSorting: DEFAULT_SORTING,
    validSortIds: VALID_SORT_IDS,
    validHideableColumnIds: VALID_HIDEABLE_COLUMNS,
  });

  const activeSort = sorting[0];
  const sortBy: RosterSortKey =
    (activeSort ? SORT_KEY_MAP[activeSort.id] : undefined) ?? 'startTime';
  const sortDir: 'asc' | 'desc' = activeSort?.desc ? 'desc' : 'asc';

  const isInitialQuery =
    Boolean(initialData) &&
    page === initialData?.page &&
    pageSize === initialData?.pageSize &&
    sortBy === 'startTime' &&
    sortDir === 'asc' &&
    debouncedSearch === '';

  const { data, isPending, isFetching, isError, error, refetch } = useQuery({
    queryKey: ['today-roster', { page, pageSize, sortBy, sortDir, search: debouncedSearch }],
    queryFn: ({ signal }) =>
      fetchApiJson<RosterResponse>(
        '/api/attendance/roster',
        { page, pageSize, sortBy, sortDir, search: debouncedSearch },
        signal
      ),
    initialData: isInitialQuery ? initialData : undefined,
    placeholderData: keepPreviousData,
  });

  const rosterData: RosterResponse = data ??
    initialData ?? {
      rows: [],
      page,
      pageSize,
      totalCount: 0,
      totalPages: 1,
      todayStr: '',
      businessTz: '',
    };

  const columns = useMemo<ColumnDef<RosterRow>[]>(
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
        cell: ({ row }) => <span>{row.original.employeeName}</span>,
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
        cell: ({ row }) => <span>{row.original.employeeCode}</span>,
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
        cell: ({ row }) => <span>{row.original.shiftHour}</span>,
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
          const status = row.original.status;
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
        id: 'punctuality',
        accessorKey: 'punctuality',
        header: () => (
          <>
            <Target className="size-4 shrink-0" />
            <span>Punctuality</span>
          </>
        ),
        cell: ({ row }) => {
          const { punctuality, lateMinutes } = row.original;
          if (!punctuality) return <span>—</span>;
          return (
            <span>
              {punctuality}
              {lateMinutes > 0 ? ` (+${lateMinutes}m)` : ''}
            </span>
          );
        },
      },
      {
        id: 'clockInAt',
        accessorKey: 'clockInTime',
        header: () => (
          <>
            <ArrowLeftRight className="size-4 shrink-0" />
            <span>Clock In / Out</span>
          </>
        ),
        cell: ({ row }) => (
          <span>
            {row.original.clockInTime} / {row.original.clockOutTime}
          </span>
        ),
      },
    ],
    []
  );

  const table = useReactTable({
    data: rosterData.rows,
    columns,
    state: {
      sorting,
      columnVisibility,
    },
    manualSorting: true,
    manualPagination: true,
    pageCount: rosterData.totalPages,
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
    <div>
      <DataTable.Toolbar
        searchValue={searchInput}
        onSearchChange={setSearchInput}
        searchPlaceholder="Search employee by name or ID"
        columns={columnToggles}
        isFetching={isFetching}
        onRefresh={() => void refetch()}
      />

      {isError && (
        <Alert variant="destructive" className="mb-3">
          <AlertCircle />
          <AlertTitle>Unable to load roster</AlertTitle>
          <AlertDescription>
            {error instanceof Error ? error.message : 'Failed to load roster.'}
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
                  <DataTable.Data key={`${rowIdx}-${col.id}`}>
                    <Skeleton className="h-4 w-full max-w-36" />
                  </DataTable.Data>
                ))}
              </DataTable.Row>
            ))
          ) : table.getRowModel().rows.length === 0 ? (
            <DataTable.Row>
              <DataTable.Data colSpan={visibleColCount} className="justify-center p-0 hover:bg-transparent">
                <Empty>
                  <EmptyHeader>
                    <EmptyMedia variant="icon">
                      <CalendarX2 />
                    </EmptyMedia>
                    <EmptyTitle>
                      {debouncedSearch ? 'No matching employees' : 'No shifts scheduled today'}
                    </EmptyTitle>
                    <EmptyDescription>
                      {debouncedSearch
                        ? `No employees matching "${debouncedSearch}" are scheduled today.`
                        : `There are no shifts assigned for ${formatFullDate(rosterData.todayStr)}.`}
                    </EmptyDescription>
                  </EmptyHeader>
                  {!debouncedSearch && (
                    <EmptyContent>
                      <Button
                        variant="outline"
                        size="sm"
                        nativeButton={false}
                        render={<Link href="/admin/shifts" />}
                      >
                        Assign shifts
                      </Button>
                    </EmptyContent>
                  )}
                </Empty>
              </DataTable.Data>
            </DataTable.Row>
          ) : (
            table.getRowModel().rows.map((row) => (
              <DataTable.Row key={row.original.assignmentId}>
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

      <DataTable.Pagination
        page={rosterData.page}
        pageSize={rosterData.pageSize}
        totalCount={rosterData.totalCount}
        totalPages={rosterData.totalPages}
        isFetching={isFetching}
        onPageChange={setPage}
        onPageSizeChange={setPageSize}
      />
    </div>
  );
}

export default function RosterDataTable({ initialData }: { initialData?: RosterResponse }) {
  return (
    <Suspense fallback={null}>
      <RosterDataTableInner initialData={initialData} />
    </Suspense>
  );
}
