'use client';

import { Suspense, useCallback, useMemo, useState } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  flexRender,
  getCoreRowModel,
  useReactTable,
  type ColumnDef,
} from '@tanstack/react-table';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  KeyRound,
  LogOut,
  Mail,
  MoreHorizontal,
  Settings2,
  Shield,
  ShieldCheck,
  ShieldOff,
  Users,
} from 'lucide-react';
import { revokeAdminSession } from '@/features/auth/actions/auth';
import { useTableStorageState } from '@/hooks/use-table-storage-state';
import { fetchApiJson } from '@/lib/api-client';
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
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import { Skeleton } from '@/components/ui/skeleton';

type AdminSortKey = 'id' | 'name' | 'email' | 'role' | 'isActive' | 'sessionVersion';

export interface AdminAccountRow {
  id: number;
  name: string;
  email: string;
  role: string;
  isActive: boolean;
  sessionVersion: number;
}

interface AdminsResponse {
  currentAdminId: number;
  rows: AdminAccountRow[];
  page: number;
  pageSize: number;
  totalCount: number;
  totalPages: number;
}

const COLUMN_LABELS: Record<string, string> = {
  name: 'Admin',
  email: 'Email',
  role: 'Role',
  isActive: 'Status',
  sessionVersion: 'Session Ver.',
  actions: 'Actions',
};

const SORT_KEY_MAP: Record<string, AdminSortKey> = {
  name: 'name',
  email: 'email',
  role: 'role',
  isActive: 'isActive',
  sessionVersion: 'sessionVersion',
};

const VALID_SORT_IDS = Object.keys(SORT_KEY_MAP);
const VALID_HIDEABLE_COLUMNS = Object.keys(COLUMN_LABELS).filter(
  (id) => id !== 'name' && id !== 'actions'
);

function AdminsDataTableInner() {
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
    storageKey: 'attendance-app:table:admins',
    defaultPage: 1,
    defaultPageSize: 10,
    validSortIds: VALID_SORT_IDS,
    validHideableColumnIds: VALID_HIDEABLE_COLUMNS,
  });

  const [actionBanner, setActionBanner] = useState<{ text: string; isError?: boolean } | null>(
    null
  );
  const [busyId, setBusyId] = useState<number | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<{
    type: 'revoke' | 'disable';
    admin: AdminAccountRow;
  } | null>(null);

  const activeSort = sorting[0];
  const sortBy: AdminSortKey = (activeSort ? SORT_KEY_MAP[activeSort.id] : undefined) ?? 'id';
  const sortDir: 'asc' | 'desc' = activeSort?.desc ? 'desc' : 'asc';

  const { data, isPending, isFetching, isError, error, refetch } = useQuery({
    queryKey: ['admins-directory', { page, pageSize, sortBy, sortDir, search: debouncedSearch }],
    queryFn: ({ signal }) =>
      fetchApiJson<AdminsResponse>(
        '/api/admins',
        { page, pageSize, sortBy, sortDir, search: debouncedSearch },
        signal
      ),
    placeholderData: keepPreviousData,
  });

  const directoryData: AdminsResponse = data ?? {
    currentAdminId: -1,
    rows: [],
    page,
    pageSize,
    totalCount: 0,
    totalPages: 1,
  };

  const handleRevoke = useCallback(
    async (admin: AdminAccountRow, isActive?: boolean) => {
      setBusyId(admin.id);
      setActionBanner(null);

      const fd = new FormData();
      fd.set('targetAdminId', String(admin.id));
      if (isActive !== undefined) {
        fd.set('isActive', String(isActive));
      }

      const { error: actionError } = await revokeAdminSession(fd);
      setBusyId(null);

      if (actionError) {
        setActionBanner({ text: actionError.message, isError: true });
        return;
      }

      setActionBanner({
        text:
          isActive === undefined
            ? `Revoked all active sessions for ${admin.name}.`
            : isActive
              ? `Enabled admin account for ${admin.name}.`
              : `Disabled admin account for ${admin.name}.`,
        isError: false,
      });
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['admins-directory'] }),
        qc.invalidateQueries({ queryKey: ['admins-stats'] }),
      ]);
    },
    [qc]
  );

  const columns = useMemo<ColumnDef<AdminAccountRow>[]>(
    () => [
      {
        id: 'name',
        accessorKey: 'name',
        enableHiding: false,
        header: () => (
          <>
            <Users className="size-4 shrink-0" />
            <span>Admin</span>
          </>
        ),
        cell: ({ row }) => {
          const isSelf = row.original.id === directoryData.currentAdminId;
          return (
            <div className="flex items-center gap-2 text-foreground">
              <span>{row.original.name}</span>
              {isSelf && <Badge variant="secondary">You</Badge>}
            </div>
          );
        },
      },
      {
        id: 'email',
        accessorKey: 'email',
        header: () => (
          <>
            <Mail className="size-4 shrink-0" />
            <span>Email</span>
          </>
        ),
        cell: ({ row }) => (
          <span className="text-sm text-muted-foreground">{row.original.email}</span>
        ),
      },
      {
        id: 'role',
        accessorKey: 'role',
        header: () => (
          <>
            <Shield className="size-4 shrink-0" />
            <span>Role</span>
          </>
        ),
        cell: ({ row }) => (
          <Badge variant={row.original.role === 'SUPER_ADMIN' ? 'default' : 'outline'}>
            {row.original.role}
          </Badge>
        ),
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
            <Badge variant="destructive">Disabled</Badge>
          ),
      },
      {
        id: 'sessionVersion',
        accessorKey: 'sessionVersion',
        header: () => (
          <>
            <KeyRound className="size-4 shrink-0" />
            <span>Session Ver.</span>
          </>
        ),
        cell: ({ row }) => (
          <span className="text-sm text-muted-foreground tabular-nums">
            v{row.original.sessionVersion}
          </span>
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
          const admin = row.original;
          const isSelf = admin.id === directoryData.currentAdminId;
          const isBusy = busyId === admin.id;

          return (
            <div className="flex justify-end w-full">
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <Button
                      type="button"
                      variant="outline"
                      size="icon-sm"
                      aria-label={`Actions for ${admin.name}`}
                      disabled={isBusy}
                    />
                  }
                >
                  <MoreHorizontal className="size-4" />
                </DropdownMenuTrigger>

                <DropdownMenuContent align="end" className="w-48">
                  <DropdownMenuItem
                    disabled={isBusy}
                    onClick={() => setPendingConfirm({ type: 'revoke', admin })}
                  >
                    <LogOut className="size-4 text-muted-foreground" />
                    <span>Revoke sessions</span>
                  </DropdownMenuItem>

                  {!isSelf && (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        disabled={isBusy}
                        variant={admin.isActive ? 'destructive' : 'default'}
                        onClick={() => {
                          if (admin.isActive) {
                            setPendingConfirm({ type: 'disable', admin });
                          } else {
                            void handleRevoke(admin, true);
                          }
                        }}
                      >
                        {admin.isActive ? (
                          <>
                            <ShieldOff className="size-4" />
                            <span>Disable account</span>
                          </>
                        ) : (
                          <>
                            <ShieldCheck className="size-4" />
                            <span>Enable account</span>
                          </>
                        )}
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
    [busyId, directoryData.currentAdminId, handleRevoke]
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
        searchPlaceholder="Search admin by name or email"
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
          <AlertTitle>Unable to load administrators</AlertTitle>
          <AlertDescription>
            {error instanceof Error ? error.message : 'Failed to load administrators.'}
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
                      <Shield />
                    </EmptyMedia>
                    <EmptyTitle>
                      {debouncedSearch ? 'No matching administrators' : 'No administrator accounts'}
                    </EmptyTitle>
                    <EmptyDescription>
                      {debouncedSearch
                        ? `No administrators matching "${debouncedSearch}" were found.`
                        : 'Click "Add admin" above to create an administrator account.'}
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

      <ConfirmDialog
        open={pendingConfirm !== null}
        onOpenChange={(open) => {
          if (!open) setPendingConfirm(null);
        }}
        title={
          pendingConfirm?.type === 'disable'
            ? 'Disable admin account?'
            : 'Revoke all active sessions?'
        }
        description={
          pendingConfirm?.type === 'disable'
            ? `${pendingConfirm.admin.name} (${pendingConfirm.admin.email}) will be logged out immediately and blocked from signing back in until re-enabled.`
            : pendingConfirm
              ? `This immediately logs ${pendingConfirm.admin.name} out of all active devices${
                  pendingConfirm.admin.id === directoryData.currentAdminId
                    ? ', including your current session'
                    : ''
                }.`
              : ''
        }
        confirmLabel={
          pendingConfirm?.type === 'disable' ? 'Disable account' : 'Revoke sessions'
        }
        variant="destructive"
        pending={busyId !== null}
        onConfirm={async () => {
          if (!pendingConfirm) return;
          const { type, admin } = pendingConfirm;
          setPendingConfirm(null);
          if (type === 'disable') await handleRevoke(admin, false);
          else await handleRevoke(admin);
        }}
      />
    </div>
  );
}

export function AdminsClient() {
  return (
    <Suspense fallback={null}>
      <AdminsDataTableInner />
    </Suspense>
  );
}
