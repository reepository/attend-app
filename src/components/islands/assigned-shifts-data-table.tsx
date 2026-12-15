import { useEffect, useMemo, useRef, useState } from 'react';
import { actions } from 'astro:actions';
import {
  keepPreviousData,
  QueryClient,
  QueryClientProvider,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import {
  flexRender,
  getCoreRowModel,
  useReactTable,
  type ColumnDef,
  type SortingState,
  type VisibilityState,
} from '@tanstack/react-table';
import {
  Calendar,
  Check,
  Clock,
  Hourglass,
  IdCard,
  MoreHorizontal,
  Settings2,
  Timer,
  Trash2,
  Users,
} from 'lucide-react';
import type {
  AssignedShiftRow,
  AssignedShiftsResponse,
  AssignedShiftSortKey,
} from '@/lib/shifts-directory';
import { Alert } from './alert';
import { Badge } from './badge';
import { DataTable, type DataTableColumnToggle } from './data-table';
import { Skeleton } from './skeleton';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 15_000,
      refetchOnWindowFocus: false,
    },
  },
});

const COLUMN_LABELS: Record<string, string> = {
  shiftDate: 'Shift date',
  employeeName: 'Employee',
  employeeCode: 'Employee ID',
  shiftName: 'Shift',
  shiftHour: 'Shift hour',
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

function AssignedShiftsDataTableInner({
  initialData,
}: {
  initialData: AssignedShiftsResponse;
}) {
  const qc = useQueryClient();
  const [page, setPage] = useState(initialData.page);
  const [pageSize, setPageSize] = useState(initialData.pageSize);
  const [sorting, setSorting] = useState<SortingState>([
    { id: 'shiftDate', desc: true },
  ]);
  const [columnVisibility, setColumnVisibility] = useState<VisibilityState>({});
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [openMenuId, setOpenMenuId] = useState<number | null>(null);
  const menuContainerRef = useRef<HTMLDivElement | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [actionBanner, setActionBanner] = useState<{
    text: string;
    isError?: boolean;
  } | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    if (openMenuId === null) return;
    const handleOutsideClick = (e: MouseEvent) => {
      if (
        menuContainerRef.current &&
        !menuContainerRef.current.contains(e.target as Node)
      ) {
        setOpenMenuId(null);
      }
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenMenuId(null);
    };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [openMenuId]);

  const activeSort = sorting[0];
  const sortBy: AssignedShiftSortKey =
    (activeSort ? SORT_KEY_MAP[activeSort.id] : undefined) ?? 'shiftDate';
  const sortDir: 'asc' | 'desc' = activeSort?.desc ? 'desc' : 'asc';

  const isInitialQuery =
    page === initialData.page &&
    pageSize === initialData.pageSize &&
    sortBy === 'shiftDate' &&
    sortDir === 'desc' &&
    debouncedSearch === '';

  const { data, isFetching, isError, error } = useQuery({
    queryKey: [
      'assigned-shifts',
      { page, pageSize, sortBy, sortDir, search: debouncedSearch },
    ],
    queryFn: async () => {
      const res = await actions.shifts.getAssignedShifts({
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

  const listData = data ?? initialData;

  const handleDeleteAssignment = async (item: AssignedShiftRow) => {
    setBusyId(item.id);
    setActionBanner(null);
    const fd = new FormData();
    fd.set('employeeShiftId', String(item.id));

    const res = await actions.shifts.deleteEmployeeShift(fd);
    setBusyId(null);
    if (res.error) {
      setActionBanner({ text: res.error.message, isError: true });
      return;
    }
    setActionBanner({
      text: `Removed ${item.shiftName} on ${item.shiftDate} for ${item.employeeName}.`,
    });
    await qc.invalidateQueries({ queryKey: ['assigned-shifts'] });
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
          <span className="text-sm text-foreground">{row.original.shiftDate}</span>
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
              <Badge variant="info">+1d overnight</Badge>
            )}
          </div>
        ),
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
            <Badge>Disabled</Badge>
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
              ? 'success'
              : status === 'CLOCKED_IN'
                ? 'info'
                : status === 'MISSING_CLOCK_OUT'
                  ? 'danger'
                  : 'default';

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
          const isOpen = openMenuId === item.id;

          return (
            <div
              className="relative flex justify-end w-full"
              ref={isOpen ? menuContainerRef : undefined}
            >
              <button
                type="button"
                aria-label={`Actions for ${item.employeeName}`}
                aria-expanded={isOpen}
                disabled={isBusy}
                onClick={() => setOpenMenuId(isOpen ? null : item.id)}
                className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-md border border-border bg-background text-foreground hover:bg-accent disabled:opacity-50"
              >
                <MoreHorizontal className="size-4" />
              </button>

              {isOpen && (
                <div className="absolute right-0 top-9 z-30 w-44 rounded-lg border border-border bg-card p-1.5 shadow-lg">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => {
                      setOpenMenuId(null);
                      handleDeleteAssignment(item);
                    }}
                    className="flex w-full cursor-pointer items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-sm font-medium text-destructive hover:bg-muted disabled:opacity-50"
                  >
                    <Trash2 className="size-4" />
                    <span>Remove shift</span>
                  </button>
                </div>
              )}
            </div>
          );
        },
      },
    ],
    [busyId, openMenuId]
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
    onSortingChange: (updater) => {
      setSorting((prev) =>
        typeof updater === 'function' ? updater(prev) : updater
      );
      setPage(1);
    },
    onColumnVisibilityChange: setColumnVisibility,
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
      />

      {actionBanner && (
        <Alert
          variant={actionBanner.isError ? 'error' : 'success'}
          className="mb-3"
        >
          <p>{actionBanner.text}</p>
        </Alert>
      )}

      {isError && (
        <Alert variant="error" className="mb-3">
          <p>
            {error instanceof Error
              ? error.message
              : 'Failed to load scheduled shifts.'}
          </p>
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
                    header.id === 'actions' ? 'max-w-28 justify-end' : undefined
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
          {isFetching ? (
            Array.from({ length: pageSize }).map((_, rowIdx) => (
              <DataTable.Row key={`skeleton-${rowIdx}`}>
                {table.getVisibleLeafColumns().map((col) => (
                  <DataTable.Data
                    key={`${rowIdx}-${col.id}`}
                    className={
                      col.id === 'actions' ? 'max-w-28 justify-end' : undefined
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
                className="justify-center py-8 text-muted-foreground"
              >
                {debouncedSearch
                  ? `No scheduled shifts matching "${debouncedSearch}".`
                  : 'No shifts assigned yet. Use the form on the right to schedule employees.'}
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
                        ? 'max-w-28 justify-end'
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
        onPageSizeChange={(newSize) => {
          setPageSize(newSize);
          setPage(1);
        }}
      />
    </div>
  );
}

export default function AssignedShiftsDataTable({
  initialData,
}: {
  initialData: AssignedShiftsResponse;
}) {
  return (
    <QueryClientProvider client={queryClient}>
      <AssignedShiftsDataTableInner initialData={initialData} />
    </QueryClientProvider>
  );
}

