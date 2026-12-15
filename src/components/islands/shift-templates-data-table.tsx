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
  Archive,
  ArchiveRestore,
  Check,
  Clock,
  Hourglass,
  MoreHorizontal,
  Settings2,
  Timer,
} from 'lucide-react';
import type {
  ShiftTemplateRow,
  ShiftTemplatesResponse,
  ShiftTemplateSortKey,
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
  name: 'Shift name',
  hours: 'Hours',
  graceLateMinutes: 'Grace period',
  isArchived: 'Status',
  actions: 'Actions',
};

const SORT_KEY_MAP: Record<string, ShiftTemplateSortKey> = {
  name: 'name',
  hours: 'startTime',
  graceLateMinutes: 'graceLateMinutes',
  isArchived: 'archivedAt',
};

function ShiftTemplatesDataTableInner({
  initialData,
}: {
  initialData: ShiftTemplatesResponse;
}) {
  const qc = useQueryClient();
  const [page, setPage] = useState(initialData.page);
  const [pageSize, setPageSize] = useState(initialData.pageSize);
  const [sorting, setSorting] = useState<SortingState>([]);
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
  const sortBy: ShiftTemplateSortKey =
    (activeSort ? SORT_KEY_MAP[activeSort.id] : undefined) ?? 'id';
  const sortDir: 'asc' | 'desc' = activeSort?.desc ? 'desc' : 'asc';

  const isInitialQuery =
    page === initialData.page &&
    pageSize === initialData.pageSize &&
    sortBy === 'id' &&
    sortDir === 'asc' &&
    debouncedSearch === '';

  const { data, isFetching, isError, error } = useQuery({
    queryKey: [
      'shift-templates',
      { page, pageSize, sortBy, sortDir, search: debouncedSearch },
    ],
    queryFn: async () => {
      const res = await actions.shifts.getShiftTemplates({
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

  const handleToggleArchive = async (shift: ShiftTemplateRow) => {
    setBusyId(shift.id);
    setActionBanner(null);
    const fd = new FormData();
    fd.set('shiftId', String(shift.id));
    fd.set('archive', shift.isArchived ? 'false' : 'true');

    const res = await actions.shifts.toggleArchiveShiftTemplate(fd);
    setBusyId(null);
    if (res.error) {
      setActionBanner({ text: res.error.message, isError: true });
      return;
    }
    setActionBanner({
      text: `${shift.isArchived ? 'Restored' : 'Archived'} shift template "${shift.name}".`,
    });
    await qc.invalidateQueries({ queryKey: ['shift-templates'] });
  };

  const columns = useMemo<ColumnDef<ShiftTemplateRow>[]>(
    () => [
      {
        id: 'name',
        accessorKey: 'name',
        enableHiding: false,
        header: () => (
          <>
            <Hourglass className="size-3.5 shrink-0" />
            <span>Shift name</span>
          </>
        ),
        cell: ({ row }) => (
          <span className="text-foreground">{row.original.name}</span>
        ),
      },
      {
        id: 'hours',
        accessorKey: 'hours',
        header: () => (
          <>
            <Clock className="size-3.5 shrink-0" />
            <span>Hours</span>
          </>
        ),
        cell: ({ row }) => (
          <div className="flex flex-wrap items-center gap-1.5 text-sm text-foreground">
            <span>{row.original.hours}</span>
            {row.original.crossesMidnight && (
              <Badge variant="info">Crosses midnight</Badge>
            )}
          </div>
        ),
      },
      {
        id: 'graceLateMinutes',
        accessorKey: 'graceLateMinutes',
        header: () => (
          <>
            <Timer className="size-4 shrink-0" />
            <span>Grace period</span>
          </>
        ),
        cell: ({ row }) => (
          <span className="text-sm text-muted-foreground">
            {row.original.graceLateMinutes} mins
          </span>
        ),
      },
      {
        id: 'isArchived',
        accessorKey: 'isArchived',
        header: () => (
          <>
            <Check className="size-4 shrink-0" />
            <span>Status</span>
          </>
        ),
        cell: ({ row }) =>
          !row.original.isArchived ? (
            <Badge variant="success">Active</Badge>
          ) : (
            <Badge className="text-muted-foreground">Archived</Badge>
          ),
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
          const shift = row.original;
          const isBusy = busyId === shift.id;
          const isOpen = openMenuId === shift.id;

          return (
            <div
              className="relative flex justify-end w-full"
              ref={isOpen ? menuContainerRef : undefined}
            >
              <button
                type="button"
                aria-label={`Actions for ${shift.name}`}
                aria-expanded={isOpen}
                disabled={isBusy}
                onClick={() => setOpenMenuId(isOpen ? null : shift.id)}
                className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-md border border-border bg-background text-foreground hover:bg-accent disabled:opacity-50"
              >
                <MoreHorizontal className="size-4" />
              </button>

              {isOpen && (
                <div className="absolute right-0 top-9 z-30 w-40 rounded-lg border border-border bg-card p-1.5 shadow-lg">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => {
                      setOpenMenuId(null);
                      handleToggleArchive(shift);
                    }}
                    className="flex w-full cursor-pointer items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-sm font-medium text-foreground hover:bg-muted disabled:opacity-50"
                  >
                    {!shift.isArchived ? (
                      <>
                        <Archive className="size-4 text-muted-foreground" />
                        <span>Archive</span>
                      </>
                    ) : (
                      <>
                        <ArchiveRestore className="size-4 text-muted-foreground" />
                        <span>Restore</span>
                      </>
                    )}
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
        searchPlaceholder="Search shift template by name"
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
              : 'Failed to load shift templates.'}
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
                  ? `No shift templates matching "${debouncedSearch}".`
                  : 'No shift templates created yet.'}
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

export default function ShiftTemplatesDataTable({
  initialData,
}: {
  initialData: ShiftTemplatesResponse;
}) {
  return (
    <QueryClientProvider client={queryClient}>
      <ShiftTemplatesDataTableInner initialData={initialData} />
    </QueryClientProvider>
  );
}

