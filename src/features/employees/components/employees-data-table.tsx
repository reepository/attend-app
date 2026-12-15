'use client';

import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import {
  keepPreviousData,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import {
  rotateEmployeeToken,
  toggleArchiveEmployee,
  updateEmployee,
  wipeEmployeeFace,
} from '@/features/employees/actions/employees';
import { fetchApiJson } from '@/lib/api-client';
import {
  flexRender,
  getCoreRowModel,
  useReactTable,
  type ColumnDef,
} from '@tanstack/react-table';
import { useTableStorageState } from '@/hooks/use-table-storage-state';
import {
  AlertCircle,
  Archive,
  ArchiveRestore,
  Check,
  CheckCircle2,
  Copy,
  IdCard,
  MapPin,
  MoreHorizontal,
  RefreshCw,
  ScanFace,
  Settings2,
  Trash2,
  Users,
  UserX,
} from 'lucide-react';
import type { EmployeeRow, EmployeesDirectoryResponse, EmployeeSortKey } from '@/features/employees/services/employees';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { DataTable, type DataTableColumnToggle } from '@/components/ui/data-table';
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import { Skeleton } from '@/components/ui/skeleton';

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

const VALID_SORT_IDS = Object.keys(SORT_KEY_MAP);
const VALID_HIDEABLE_COLUMNS = Object.keys(COLUMN_LABELS).filter(
  (id) => id !== 'name' && id !== 'actions'
);

function EmployeesDataTableInner({ initialData }: { initialData?: EmployeesDirectoryResponse }) {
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
    storageKey: 'attendance-app:table:employees',
    defaultPage: initialData?.page ?? 1,
    defaultPageSize: initialData?.pageSize ?? 10,
    validSortIds: VALID_SORT_IDS,
    validHideableColumnIds: VALID_HIDEABLE_COLUMNS,
  });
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

  const activeSort = sorting[0];
  const sortBy: EmployeeSortKey = (activeSort ? SORT_KEY_MAP[activeSort.id] : undefined) ?? 'id';
  const sortDir: 'asc' | 'desc' = activeSort?.desc ? 'desc' : 'asc';

  const isInitialQuery =
    Boolean(initialData) &&
    page === initialData?.page &&
    pageSize === initialData?.pageSize &&
    sortBy === 'id' &&
    sortDir === 'asc' &&
    debouncedSearch === '';

  const { data, isPending, isFetching, isError, error, refetch } = useQuery({
    queryKey: ['employees-directory', { page, pageSize, sortBy, sortDir, search: debouncedSearch }],
    queryFn: ({ signal }) =>
      fetchApiJson<EmployeesDirectoryResponse>(
        '/api/employees',
        { page, pageSize, sortBy, sortDir, search: debouncedSearch },
        signal
      ),
    initialData: isInitialQuery ? initialData : undefined,
    placeholderData: keepPreviousData,
  });

  const directoryData: EmployeesDirectoryResponse = data ??
    initialData ?? {
      rows: [],
      page,
      pageSize,
      totalCount: 0,
      totalPages: 1,
    };

  const refreshDirectory = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['employees-directory'] }),
      qc.invalidateQueries({ queryKey: ['employee-stats'] }),
      qc.invalidateQueries({ queryKey: ['dashboard-stats'] }),
    ]);
  };

  const handleToggleOffsite = async (emp: EmployeeRow) => {
    setBusyEmployeeId(emp.id);
    setActionBanner(null);
    const fd = new FormData();
    fd.set('employeeId', String(emp.id));
    fd.set('employeeCode', emp.employeeCode);
    fd.set('name', emp.name);
    fd.set('allowOffsite', emp.allowOffsite ? 'false' : 'true');

    const res = await updateEmployee(fd);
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
    const res = await wipeEmployeeFace(emp.id);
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
    const res = await rotateEmployeeToken(emp.id);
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
    const res = await toggleArchiveEmployee(emp.id, emp.isActive);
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
          return emp.allowOffsite ? (
            <Badge variant="secondary">Offsite allowed</Badge>
          ) : (
            <Badge variant="outline">Office geofence</Badge>
          );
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
            <Badge variant="secondary">{count} samples</Badge>
          ) : (
            <Badge variant="outline">Not enrolled</Badge>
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
            <Badge variant="default">Active</Badge>
          ) : (
            <Badge variant="outline" className="text-muted-foreground">
              Archived
            </Badge>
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

      {actionBanner && (
        <Alert variant={actionBanner.isError ? 'destructive' : 'default'} className="mb-3">
          {actionBanner.isError ? <AlertCircle /> : <CheckCircle2 />}
          <AlertTitle>{actionBanner.isError ? 'Action failed' : 'Updated'}</AlertTitle>
          <AlertDescription>{actionBanner.text}</AlertDescription>
        </Alert>
      )}

      {isError && (
        <Alert variant="destructive" className="mb-3">
          <AlertCircle />
          <AlertTitle>Unable to load employees</AlertTitle>
          <AlertDescription>
            {error instanceof Error ? error.message : 'Failed to load employees.'}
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
          {isPending ? (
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
                className="justify-center p-0 hover:bg-transparent"
              >
                <Empty>
                  <EmptyHeader>
                    <EmptyMedia variant="icon">
                      <UserX />
                    </EmptyMedia>
                    <EmptyTitle>
                      {debouncedSearch ? 'No matching employees' : 'No employees registered yet'}
                    </EmptyTitle>
                    <EmptyDescription>
                      {debouncedSearch
                        ? `No employees matching "${debouncedSearch}" were found.`
                        : 'Click "Add employee" above to register your first employee.'}
                    </EmptyDescription>
                  </EmptyHeader>
                </Empty>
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
        onPageSizeChange={setPageSize}
      />
    </div>
  );
}

export default function EmployeesDataTable({
  initialData,
}: {
  initialData?: EmployeesDirectoryResponse;
}) {
  return (
    <Suspense fallback={null}>
      <EmployeesDataTableInner initialData={initialData} />
    </Suspense>
  );
}
