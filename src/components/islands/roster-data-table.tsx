import { useEffect, useMemo, useState } from 'react';
import { actions } from 'astro:actions';
import {
  keepPreviousData,
  QueryClient,
  QueryClientProvider,
  useQuery,
} from '@tanstack/react-query';
import {
  flexRender,
  getCoreRowModel,
  useReactTable,
  type ColumnDef,
  type SortingState,
  type VisibilityState,
} from '@tanstack/react-table';
import { ArrowLeftRight, Check, Clock, Hourglass, IdCard, Target, Users } from 'lucide-react';
import type { RosterResponse, RosterRow, RosterSortKey } from '@/lib/roster';
import { DataTable, type DataTableColumnToggle } from './data-table';
import { Alert } from './alert';
import { Badge } from './badge';
import { Skeleton } from './skeleton';
import { cn } from '@/lib/utils';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 15_000,
      refetchOnWindowFocus: false,
    },
  },
});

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

function RosterDataTableInner({ initialData }: { initialData: RosterResponse }) {
  const [page, setPage] = useState(initialData.page);
  const [pageSize, setPageSize] = useState(initialData.pageSize);
  const [sorting, setSorting] = useState<SortingState>([{ id: 'shiftHour', desc: false }]);
  const [columnVisibility, setColumnVisibility] = useState<VisibilityState>({});
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const activeSort = sorting[0];
  const sortBy: RosterSortKey =
    (activeSort ? SORT_KEY_MAP[activeSort.id] : undefined) ?? 'startTime';
  const sortDir: 'asc' | 'desc' = activeSort?.desc ? 'desc' : 'asc';

  const isInitialQuery =
    page === initialData.page &&
    pageSize === initialData.pageSize &&
    sortBy === 'startTime' &&
    sortDir === 'asc' &&
    debouncedSearch === '';

  const { data, isFetching, isError, error, refetch } = useQuery({
    queryKey: ['today-roster', { page, pageSize, sortBy, sortDir, search: debouncedSearch }],
    queryFn: async () => {
      const res = await actions.attendance.getTodayRoster({
        page,
        pageSize,
        sortBy,
        sortDir,
        search: debouncedSearch,
      });
      if (res.error) throw new Error(res.error.message);
      return res.data;
    },
    initialData: isInitialQuery ? initialData : undefined,
    placeholderData: keepPreviousData,
  });

  const rosterData = data ?? initialData;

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
          const badgeClass =
            status === 'CLOCKED_OUT'
              ? 'bg-emerald-50 text-emerald-700'
              : status === 'CLOCKED_IN'
                ? 'bg-indigo-50 text-indigo-700'
                : status === 'MISSING_CLOCK_OUT'
                  ? 'bg-red-50 text-red-700'
                  : '';

          return (
            <Badge className={cn('capitalize', badgeClass)}>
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
    onSortingChange: (updater) => {
      setSorting((prev) => (typeof updater === 'function' ? updater(prev) : updater));
      setPage(1);
    },
    onColumnVisibilityChange: setColumnVisibility,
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
        <Alert variant="error" className="mb-3">
          <p>{error instanceof Error ? error.message : 'Failed to load roster.'}</p>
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
          {isFetching ? (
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
              <DataTable.Data
                colSpan={visibleColCount}
                className="justify-center py-8 text-muted-foreground"
              >
                {debouncedSearch ? (
                  <span>No employees matching "{debouncedSearch}" today.</span>
                ) : (
                  <span>
                    No shifts scheduled for today ({rosterData.todayStr}). Go to{' '}
                    <a href="/admin/shifts" className="text-indigo-600 underline">
                      Shifts
                    </a>{' '}
                    to assign employees.
                  </span>
                )}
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
        onPageSizeChange={(newSize) => {
          setPageSize(newSize);
          setPage(1);
        }}
      />
    </div>
  );
}

export default function RosterDataTable({ initialData }: { initialData: RosterResponse }) {
  return (
    <QueryClientProvider client={queryClient}>
      <RosterDataTableInner initialData={initialData} />
    </QueryClientProvider>
  );
}
