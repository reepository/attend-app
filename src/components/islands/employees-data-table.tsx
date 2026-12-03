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
  Copy,
  IdCard,
  MapPin,
  MoreHorizontal,
  RefreshCw,
  ScanFace,
  Settings2,
  Trash2,
  Users,
} from 'lucide-react';
import type { EmployeeRow, EmployeesDirectoryResponse, EmployeeSortKey } from '@/lib/employees';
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
  name: 'Employee',
  employeeCode: 'Employee ID',
  allowOffsite: 'Location policy',
  faceSampleCount: 'Face data',
  isActive: 'Status',
  actions: 'Actions',
};

const SORT_KEY_MAP: Record<string, EmployeeSortKey> = {
  name: 'name',
  employeeCode: 'employeeCode',
  allowOffsite: 'allowOffsite',
  faceSampleCount: 'faceSampleCount',
  isActive: 'isActive',
};

function EmployeesDataTableInner({ initialData }: { initialData: EmployeesDirectoryResponse }) {
  const qc = useQueryClient();
  const [page, setPage] = useState(initialData.page);
  const [pageSize, setPageSize] = useState(initialData.pageSize);
  const [sorting, setSorting] = useState<SortingState>([]);
  const [columnVisibility, setColumnVisibility] = useState<VisibilityState>({});
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [copiedId, setCopiedId] = useState<number | null>(null);
  const [openMenuId, setOpenMenuId] = useState<number | null>(null);
  const menuContainerRef = useRef<HTMLDivElement | null>(null);
  const [actionBanner, setActionBanner] = useState<{
    text: string;
    isError?: boolean;
  } | null>(null);
  const [busyEmployeeId, setBusyEmployeeId] = useState<number | null>(null);

  useEffect(() => {
    if (openMenuId === null) return;
    const handleOutsideClick = (e: MouseEvent) => {
      if (menuContainerRef.current && !menuContainerRef.current.contains(e.target as Node)) {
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

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const activeSort = sorting[0];
  const sortBy: EmployeeSortKey = (activeSort ? SORT_KEY_MAP[activeSort.id] : undefined) ?? 'id';
  const sortDir: 'asc' | 'desc' = activeSort?.desc ? 'desc' : 'asc';

  const isInitialQuery =
    page === initialData.page &&
    pageSize === initialData.pageSize &&
    sortBy === 'id' &&
    sortDir === 'asc' &&
    debouncedSearch === '';

  const { data, isFetching, isError, error, refetch } = useQuery({
    queryKey: ['employees-directory', { page, pageSize, sortBy, sortDir, search: debouncedSearch }],
    queryFn: async () => {
      const res = await actions.employees.getEmployeesDirectory({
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

  const directoryData = data ?? initialData;

  const refreshDirectory = async () => {
    await qc.invalidateQueries({ queryKey: ['employees-directory'] });
  };

  const handleToggleOffsite = async (emp: EmployeeRow) => {
    setBusyEmployeeId(emp.id);
    setActionBanner(null);
    const fd = new FormData();
    fd.set('employeeId', String(emp.id));
    fd.set('employeeCode', emp.employeeCode);
    fd.set('name', emp.name);
    fd.set('allowOffsite', emp.allowOffsite ? 'false' : 'true');

    const res = await actions.employees.updateEmployee(fd);
    setBusyEmployeeId(null);
    if (res.error) {
      setActionBanner({ text: res.error.message, isError: true });
      return;
    }
    await refreshDirectory();
  };

  const handleWipeFace = async (emp: EmployeeRow) => {
    setBusyEmployeeId(emp.id);
    setActionBanner(null);
    const fd = new FormData();
    fd.set('employeeId', String(emp.id));

    const res = await actions.employees.wipeEmployeeFace(fd);
    setBusyEmployeeId(null);
    if (res.error) {
      setActionBanner({ text: res.error.message, isError: true });
      return;
    }
    setActionBanner({ text: `Wiped biometric face data for ${emp.name}.` });
    await refreshDirectory();
  };

  const handleRotateToken = async (emp: EmployeeRow) => {
    setBusyEmployeeId(emp.id);
    setActionBanner(null);
    const fd = new FormData();
    fd.set('employeeId', String(emp.id));

    const res = await actions.employees.rotateEmployeeToken(fd);
    setBusyEmployeeId(null);
    if (res.error) {
      setActionBanner({ text: res.error.message, isError: true });
      return;
    }
    setActionBanner({
      text: `Rotated personal check-in token for ${emp.name}. Old links are now invalid.`,
    });
    await refreshDirectory();
  };

  const handleToggleArchive = async (emp: EmployeeRow) => {
    setBusyEmployeeId(emp.id);
    setActionBanner(null);
    const fd = new FormData();
    fd.set('employeeId', String(emp.id));
    fd.set('archive', emp.isActive ? 'true' : 'false');

    const res = await actions.employees.toggleArchiveEmployee(fd);
    setBusyEmployeeId(null);
    if (res.error) {
      setActionBanner({ text: res.error.message, isError: true });
      return;
    }
    await refreshDirectory();
  };

  const handleCopyLink = async (emp: EmployeeRow) => {
    const fullUrl = new URL(`/check-in/${emp.personalToken}`, window.location.origin).href;
    await navigator.clipboard.writeText(fullUrl);
    setCopiedId(emp.id);
    setTimeout(() => {
      setCopiedId((prev) => (prev === emp.id ? null : prev));
    }, 1500);
  };

  const columns = useMemo<ColumnDef<EmployeeRow>[]>(
    () => [
      {
        id: 'name',
        accessorKey: 'name',
        enableHiding: false,
        header: () => (
          <>
            <Users className="size-4 shrink-0" />
            <span>Employee</span>
          </>
        ),
        cell: ({ row }) => <span className="text-foreground truncate">{row.original.name}</span>,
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
          <span className="text-sm text-foreground">{row.original.employeeCode}</span>
        ),
      },
      {
        id: 'allowOffsite',
        accessorKey: 'allowOffsite',
        header: () => (
          <>
            <MapPin className="size-4 shrink-0" />
            <span>Location policy</span>
          </>
        ),
        cell: ({ row }) => {
          const emp = row.original;
          return emp.allowOffsite ? <Badge>Offsite allowed</Badge> : <Badge>Office geofence</Badge>;
        },
      },
      {
        id: 'faceSampleCount',
        accessorKey: 'faceSampleCount',
        header: () => (
          <>
            <ScanFace className="size-4 shrink-0" />
            <span>Face data</span>
          </>
        ),
        cell: ({ row }) => {
          const count = row.original.faceSampleCount;
          return count > 0 ? (
            <Badge variant="info">{count} samples</Badge>
          ) : (
            <Badge variant="warning">Not enrolled</Badge>
          );
        },
      },
      {
        id: 'isActive',
        accessorKey: 'isActive',
        header: () => (
          <>
            <Check className="size-4 shrink-0" />
            <span>Status</span>
          </>
        ),
        cell: ({ row }) =>
          row.original.isActive ? (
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
          const emp = row.original;
          const isBusy = busyEmployeeId === emp.id;
          const isOpen = openMenuId === emp.id;

          return (
            <div
              className="relative flex justify-end w-full"
              ref={isOpen ? menuContainerRef : undefined}
            >
              <button
                type="button"
                aria-label={`Actions for ${emp.name}`}
                aria-expanded={isOpen}
                disabled={isBusy}
                onClick={() => setOpenMenuId(isOpen ? null : emp.id)}
                className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-md border border-border bg-background text-foreground hover:bg-accent disabled:opacity-50"
              >
                <MoreHorizontal className="size-4" />
              </button>

              {isOpen && (
                <div className="absolute right-0 top-9 z-30 w-56 rounded-lg border border-border bg-card p-1.5 shadow-lg">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => {
                      setOpenMenuId(null);
                      handleToggleOffsite(emp);
                    }}
                    className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-sm font-medium text-foreground hover:bg-muted disabled:opacity-50"
                  >
                    <span className="flex items-center gap-2">
                      <MapPin className="size-4 text-muted-foreground" />
                      <span>Allow offsite</span>
                    </span>
                    {emp.allowOffsite && <Check className="size-4 text-emerald-600" />}
                  </button>

                  <button
                    type="button"
                    data-employee-id={emp.id}
                    data-employee-name={emp.name}
                    onClick={() => setOpenMenuId(null)}
                    className="enroll-face-btn flex w-full cursor-pointer items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-sm font-medium text-foreground hover:bg-muted"
                  >
                    <ScanFace className="size-4 text-muted-foreground" />
                    <span>{emp.faceSampleCount > 0 ? 'Re-enroll face' : 'Enroll face'}</span>
                  </button>

                  {emp.faceSampleCount > 0 && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => {
                        setOpenMenuId(null);
                        handleWipeFace(emp);
                      }}
                      className="flex w-full cursor-pointer items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-sm font-medium text-foreground hover:bg-muted disabled:opacity-50"
                    >
                      <Trash2 className="size-4 text-muted-foreground" />
                      <span>Wipe face</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      handleCopyLink(emp);
                      setOpenMenuId(null);
                    }}
                    className="flex w-full cursor-pointer items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-sm font-medium text-foreground hover:bg-muted"
                  >
                    <Copy className="size-4 text-muted-foreground" />
                    <span>{copiedId === emp.id ? 'Copied!' : 'Copy check-in link'}</span>
                  </button>

                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => {
                      setOpenMenuId(null);
                      handleRotateToken(emp);
                    }}
                    className="flex w-full cursor-pointer items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-sm font-medium text-foreground hover:bg-muted disabled:opacity-50"
                  >
                    <RefreshCw className="size-4 text-muted-foreground" />
                    <span>Rotate token</span>
                  </button>

                  <div className="my-1 border-t border-border" />

                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => {
                      setOpenMenuId(null);
                      handleToggleArchive(emp);
                    }}
                    className={`flex w-full cursor-pointer items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-sm font-medium hover:bg-muted disabled:opacity-50 ${
                      emp.isActive ? 'text-destructive' : 'text-foreground'
                    }`}
                  >
                    {emp.isActive ? (
                      <>
                        <Archive className="size-4" />
                        <span>Archive</span>
                      </>
                    ) : (
                      <>
                        <ArchiveRestore className="size-4" />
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
    [busyEmployeeId, copiedId, openMenuId]
  );

  const table = useReactTable({
    data: directoryData.rows,
    columns,
    state: {
      sorting,
      columnVisibility,
    },
    manualSorting: true,
    manualPagination: true,
    pageCount: directoryData.totalPages,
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

      {actionBanner && (
        <Alert variant={actionBanner.isError ? 'error' : 'warning'} className="mb-3">
          <p>{actionBanner.text}</p>
        </Alert>
      )}

      {isError && (
        <Alert variant="error" className="mb-3">
          <p>{error instanceof Error ? error.message : 'Failed to load employees.'}</p>
        </Alert>
      )}

      <DataTable>
        <DataTable.Header>
          {table.getHeaderGroups().map((headerGroup) => (
            <DataTable.Row key={headerGroup.id}>
              {headerGroup.headers.map((header) => (
                <DataTable.Head
                  key={header.id}
                  className={header.id === 'actions' ? 'max-w-28 justify-end' : undefined}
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
                  <DataTable.Data
                    key={`${rowIdx}-${col.id}`}
                    className={col.id === 'actions' ? 'max-w-28 justify-end' : undefined}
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
                  ? `No employees matching "${debouncedSearch}".`
                  : 'No employees registered yet. Add your first employee on the right.'}
              </DataTable.Data>
            </DataTable.Row>
          ) : (
            table.getRowModel().rows.map((row) => (
              <DataTable.Row key={row.original.id}>
                {row.getVisibleCells().map((cell) => (
                  <DataTable.Data
                    key={cell.id}
                    className={cell.column.id === 'actions' ? 'max-w-28 justify-end' : undefined}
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
        page={directoryData.page}
        pageSize={directoryData.pageSize}
        totalCount={directoryData.totalCount}
        totalPages={directoryData.totalPages}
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

export default function EmployeesDataTable({
  initialData,
}: {
  initialData: EmployeesDirectoryResponse;
}) {
  return (
    <QueryClientProvider client={queryClient}>
      <EmployeesDataTableInner initialData={initialData} />
    </QueryClientProvider>
  );
}
