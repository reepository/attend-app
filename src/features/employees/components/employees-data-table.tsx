'use client';

import { Suspense, useCallback, useMemo, useState, type FormEvent } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  rotateEmployeeToken,
  toggleArchiveEmployee,
  updateEmployee,
  wipeEmployeeFace,
} from '@/features/employees/actions/employees';
import { fetchApiJson } from '@/lib/api-client';
import { flexRender, getCoreRowModel, useReactTable, type ColumnDef } from '@tanstack/react-table';
import { useTableStorageState } from '@/hooks/use-table-storage-state';
import {
  AlertCircle,
  Archive,
  ArchiveRestore,
  Building2,
  Check,
  CheckCircle2,
  Copy,
  IdCard,
  MapPin,
  MoreHorizontal,
  Pencil,
  RefreshCw,
  ScanFace,
  Settings2,
  Trash2,
  Users,
  UserX,
} from 'lucide-react';
import type {
  EmployeeRow,
  EmployeesDirectoryResponse,
  EmployeeSortKey,
} from '@/features/employees/services/employees';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Banner, BannerDescription, BannerTitle } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { DataTable, type DataTableColumnToggle } from '@/components/ui/data-table';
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
import { Skeleton } from '@/components/ui/skeleton';

const COLUMN_LABELS: Record<string, string> = {
  name: 'Employee',
  employeeCode: 'Employee ID',
  department: 'Department',
  allowOffsite: 'Default location',
  faceSampleCount: 'Face data',
  isActive: 'Status',
  actions: 'Actions',
};

const SORT_KEY_MAP: Record<string, EmployeeSortKey> = {
  name: 'name',
  employeeCode: 'employeeCode',
  department: 'department',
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
  const [actionBanner, setActionBanner] = useState<{
    text: string;
    isError?: boolean;
  } | null>(null);
  const [busyEmployeeId, setBusyEmployeeId] = useState<number | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<{
    type: 'wipe-face' | 'rotate-token' | 'archive';
    employee: EmployeeRow;
  } | null>(null);
  const [editingEmployee, setEditingEmployee] = useState<EmployeeRow | null>(null);
  const [editCode, setEditCode] = useState('');
  const [editName, setEditName] = useState('');
  const [editDepartment, setEditDepartment] = useState('');
  const [editAllowOffsite, setEditAllowOffsite] = useState(false);
  const [editPending, setEditPending] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  const openEditDialog = (emp: EmployeeRow) => {
    setEditingEmployee(emp);
    setEditCode(emp.employeeCode);
    setEditName(emp.name);
    setEditDepartment(emp.department ?? '');
    setEditAllowOffsite(emp.allowOffsite);
    setEditError(null);
  };

  const handleEditSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!editingEmployee) return;

    setEditPending(true);
    setEditError(null);

    const formData = new FormData();
    formData.set('employeeId', String(editingEmployee.id));
    formData.set('employeeCode', editCode);
    formData.set('name', editName);
    formData.set('department', editDepartment);
    if (editAllowOffsite) {
      formData.set('allowOffsite', 'true');
    }

    const res = await updateEmployee(formData);
    setEditPending(false);

    if (res.error) {
      setEditError(res.error.message);
      return;
    }

    const updatedName = editName.trim();
    setEditingEmployee(null);
    setActionBanner({ text: `Updated employee "${updatedName}".` });
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['employees-directory'] }),
      qc.invalidateQueries({ queryKey: ['today-roster'] }),
      qc.invalidateQueries({ queryKey: ['assigned-shifts'] }),
      qc.invalidateQueries({ queryKey: ['attendance-logs'] }),
    ]);
  };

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

  const refreshDirectory = useCallback(async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['employees-directory'] }),
      qc.invalidateQueries({ queryKey: ['employee-stats'] }),
      qc.invalidateQueries({ queryKey: ['dashboard-stats'] }),
    ]);
  }, [qc]);

  const handleToggleOffsite = useCallback(
    async (emp: EmployeeRow) => {
      setBusyEmployeeId(emp.id);
      setActionBanner(null);
      const fd = new FormData();
      fd.set('employeeId', String(emp.id));
      fd.set('employeeCode', emp.employeeCode);
      fd.set('name', emp.name);
      fd.set('department', emp.department ?? '');
      fd.set('allowOffsite', emp.allowOffsite ? 'false' : 'true');

      const res = await updateEmployee(fd);
      setBusyEmployeeId(null);
      if (res.error) {
        setActionBanner({ text: res.error.message, isError: true });
        return;
      }
      await refreshDirectory();
    },
    [refreshDirectory]
  );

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

  const handleToggleArchive = useCallback(
    async (emp: EmployeeRow) => {
      setBusyEmployeeId(emp.id);
      setActionBanner(null);
      const res = await toggleArchiveEmployee(emp.id, emp.isActive);
      setBusyEmployeeId(null);
      if (res.error) {
        setActionBanner({ text: res.error.message, isError: true });
        return;
      }
      await refreshDirectory();
    },
    [refreshDirectory]
  );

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
        id: 'department',
        accessorKey: 'department',
        header: () => (
          <>
            <Building2 className="size-4 shrink-0" />
            <span>Department</span>
          </>
        ),
        cell: ({ row }) =>
          row.original.department ? (
            <Badge variant="outline">{row.original.department}</Badge>
          ) : (
            <span className="text-sm text-muted-foreground">—</span>
          ),
      },
      {
        id: 'allowOffsite',
        accessorKey: 'allowOffsite',
        header: () => (
          <>
            <MapPin className="size-4 shrink-0" />
            <span>Default location</span>
          </>
        ),
        cell: ({ row }) => {
          const emp = row.original;
          return emp.allowOffsite ? (
            <Badge variant="secondary">Remote / Offsite</Badge>
          ) : (
            <Badge variant="outline">Office</Badge>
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

          return (
            <div className="flex justify-end w-full">
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <Button
                      type="button"
                      variant="outline"
                      size="icon-sm"
                      aria-label={`Actions for ${emp.name}`}
                      disabled={isBusy}
                    />
                  }
                >
                  <MoreHorizontal className="size-4" />
                </DropdownMenuTrigger>

                <DropdownMenuContent align="end" className="w-52">
                  <DropdownMenuItem
                    disabled={isBusy}
                    onClick={() => openEditDialog(emp)}
                  >
                    <Pencil className="size-4 text-muted-foreground" />
                    <span>Edit</span>
                  </DropdownMenuItem>

                  <DropdownMenuSeparator />

                  <DropdownMenuItem
                    disabled={isBusy}
                    onClick={() => handleToggleOffsite(emp)}
                    className="justify-between"
                  >
                    <span className="flex items-center gap-2">
                      <MapPin className="size-4 text-muted-foreground" />
                      <span>Default to offsite</span>
                    </span>
                    {emp.allowOffsite && <Check className="size-4 text-emerald-600" />}
                  </DropdownMenuItem>

                  <DropdownMenuItem
                    data-employee-id={emp.id}
                    data-employee-name={emp.name}
                    className="enroll-face-btn"
                  >
                    <ScanFace className="size-4 text-muted-foreground" />
                    <span>{emp.faceSampleCount > 0 ? 'Re-enroll face' : 'Enroll face'}</span>
                  </DropdownMenuItem>

                  {emp.faceSampleCount > 0 && (
                    <DropdownMenuItem
                      disabled={isBusy}
                      variant="destructive"
                      onClick={() => setPendingConfirm({ type: 'wipe-face', employee: emp })}
                    >
                      <Trash2 className="size-4" />
                      <span>Wipe face</span>
                    </DropdownMenuItem>
                  )}

                  <DropdownMenuItem onClick={() => handleCopyLink(emp)}>
                    <Copy className="size-4 text-muted-foreground" />
                    <span>{copiedId === emp.id ? 'Copied!' : 'Copy check-in link'}</span>
                  </DropdownMenuItem>

                  <DropdownMenuItem
                    disabled={isBusy}
                    onClick={() => setPendingConfirm({ type: 'rotate-token', employee: emp })}
                  >
                    <RefreshCw className="size-4 text-muted-foreground" />
                    <span>Rotate token</span>
                  </DropdownMenuItem>

                  <DropdownMenuSeparator />

                  <DropdownMenuItem
                    disabled={isBusy}
                    variant={emp.isActive ? 'destructive' : 'default'}
                    onClick={() => {
                      if (emp.isActive) {
                        setPendingConfirm({ type: 'archive', employee: emp });
                      } else {
                        void handleToggleArchive(emp);
                      }
                    }}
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
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          );
        },
      },
    ],
    [busyEmployeeId, copiedId, handleToggleArchive, handleToggleOffsite]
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
        page={directoryData.page}
        pageSize={directoryData.pageSize}
        totalCount={directoryData.totalCount}
        totalPages={directoryData.totalPages}
        isFetching={isFetching}
        onPageChange={setPage}
        onPageSizeChange={setPageSize}
      />

      <Dialog
        open={editingEmployee !== null}
        onOpenChange={(open) => {
          if (!open && !editPending) {
            setEditingEmployee(null);
            setEditError(null);
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Edit employee</DialogTitle>
            <DialogDescription>
              Update employee code, full name, or default work location (can be overridden per shift).
            </DialogDescription>
          </DialogHeader>

          {editError && (
            <Alert variant="destructive">
              <AlertCircle />
              <AlertTitle>Unable to update employee</AlertTitle>
              <AlertDescription>{editError}</AlertDescription>
            </Alert>
          )}

          <form id="editEmployeeForm" onSubmit={handleEditSubmit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="edit-employee-code">Employee code</Label>
              <Input
                id="edit-employee-code"
                type="text"
                value={editCode}
                onChange={(e) => setEditCode(e.target.value)}
                placeholder="EMP-001"
                required
                minLength={2}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="edit-employee-name">Full name</Label>
              <Input
                id="edit-employee-name"
                type="text"
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                placeholder="Budi Santoso"
                required
                minLength={2}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="edit-employee-department">Department / Team (optional)</Label>
              <Input
                id="edit-employee-department"
                type="text"
                value={editDepartment}
                onChange={(e) => setEditDepartment(e.target.value)}
                placeholder="e.g. Engineering, Operations, Finance"
                maxLength={60}
              />
            </div>

            <label
              htmlFor="edit-allow-offsite"
              className="flex items-start gap-2.5 pt-1 text-sm text-foreground cursor-pointer select-none"
            >
              <Checkbox
                id="edit-allow-offsite"
                checked={editAllowOffsite}
                onCheckedChange={(checked) => setEditAllowOffsite(checked === true)}
                className="mt-0.5"
              />
              <span className="flex flex-col gap-0.5">
                <span>Default to offsite / remote check-in</span>
                <span className="text-xs text-muted-foreground">
                  Exempt from office geofence by default. Can be overridden per shift.
                </span>
              </span>
            </label>
          </form>

          <DialogFooter>
            <DialogClose
              render={<Button type="button" variant="outline" disabled={editPending} />}
            >
              Cancel
            </DialogClose>
            <Button type="submit" form="editEmployeeForm" disabled={editPending}>
              {editPending ? 'Saving...' : 'Save changes'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={pendingConfirm !== null}
        onOpenChange={(open) => {
          if (!open) setPendingConfirm(null);
        }}
        title={
          pendingConfirm?.type === 'wipe-face'
            ? 'Wipe biometric face data?'
            : pendingConfirm?.type === 'rotate-token'
              ? 'Rotate personal check-in link?'
              : 'Archive employee?'
        }
        description={
          pendingConfirm?.type === 'wipe-face'
            ? `This permanently deletes all encrypted face embeddings for ${pendingConfirm.employee.name}. They will not be able to check in until re-enrolled.`
            : pendingConfirm?.type === 'rotate-token'
              ? `This immediately invalidates ${pendingConfirm.employee.name}'s current personal check-in URL. Any previously shared link will stop working.`
              : pendingConfirm
                ? `${pendingConfirm.employee.name} will be deactivated and blocked from checking in until restored.`
                : ''
        }
        confirmLabel={
          pendingConfirm?.type === 'wipe-face'
            ? 'Wipe face data'
            : pendingConfirm?.type === 'rotate-token'
              ? 'Rotate token'
              : 'Archive employee'
        }
        variant={pendingConfirm?.type === 'rotate-token' ? 'default' : 'destructive'}
        pending={busyEmployeeId !== null}
        onConfirm={async () => {
          if (!pendingConfirm) return;
          const { type, employee } = pendingConfirm;
          setPendingConfirm(null);
          if (type === 'wipe-face') await handleWipeFace(employee);
          else if (type === 'rotate-token') await handleRotateToken(employee);
          else await handleToggleArchive(employee);
        }}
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
