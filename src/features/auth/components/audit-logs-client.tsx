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
  Calendar,
  Clock,
  Eye,
  FileText,
  History,
  ScanFace,
  Settings2,
  ShieldCheck,
  Target,
  UserCheck,
  X,
} from 'lucide-react';
import type {
  AuditLogAction,
  AuditLogRow,
  AuditLogsApiResponse,
  AuditLogSortKey,
} from '@/app/api/audit-logs/route';
import { useTableStorageState } from '@/hooks/use-table-storage-state';
import { fetchApiJson } from '@/lib/api-client';
import { formatFullDate, formatShortDate } from '@/lib/date';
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
import { DatePicker } from '@/components/ui/date-picker';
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
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';

const ACTION_LABELS: Record<AuditLogAction, string> = {
  BOOTSTRAP_ADMIN: 'Bootstrap admin',
  CREATE_ADMIN: 'Create admin',
  UPDATE_GEOFENCE: 'Update settings',
  ENROLL_FACE: 'Enroll face',
  DELETE_FACE: 'Wipe face data',
  OVERRIDE_ATTENDANCE: 'Attendance / review',
  EXPORT_CSV: 'Export CSV',
};

const ACTION_FILTER_OPTIONS: Record<string, string> = {
  ALL: 'All actions',
  BOOTSTRAP_ADMIN: 'Bootstrap admin',
  CREATE_ADMIN: 'Create admin',
  UPDATE_GEOFENCE: 'Update settings',
  ENROLL_FACE: 'Enroll face',
  DELETE_FACE: 'Wipe face data',
  OVERRIDE_ATTENDANCE: 'Attendance / review',
  EXPORT_CSV: 'Export CSV',
};

const COLUMN_LABELS: Record<string, string> = {
  createdAt: 'Timestamp',
  action: 'Action',
  actorName: 'Admin',
  targetType: 'Target',
  summary: 'Details',
  actions: 'Inspect',
};

const SORT_KEY_MAP: Record<string, AuditLogSortKey> = {
  createdAt: 'createdAt',
  action: 'action',
  actorName: 'actorName',
  targetType: 'targetType',
};

const DEFAULT_SORTING: SortingState = [{ id: 'createdAt', desc: true }];
const VALID_SORT_IDS = Object.keys(SORT_KEY_MAP);
const VALID_HIDEABLE_COLUMNS = Object.keys(COLUMN_LABELS).filter(
  (id) => id !== 'createdAt' && id !== 'action' && id !== 'actions'
);

function summarizeMetadata(metadata: Record<string, unknown> | null): string {
  if (!metadata) return '—';
  const entries = Object.entries(metadata)
    .filter(([, v]) => v !== null && v !== undefined && v !== '')
    .slice(0, 3)
    .map(([k, v]) => {
      const val = typeof v === 'object' ? JSON.stringify(v) : String(v);
      return `${k}: ${val}`;
    });
  return entries.length > 0 ? entries.join(' · ') : '—';
}

function getActionBadgeVariant(
  action: AuditLogAction
): 'default' | 'secondary' | 'outline' | 'destructive' {
  if (action === 'DELETE_FACE') return 'destructive';
  if (action === 'OVERRIDE_ATTENDANCE' || action === 'UPDATE_GEOFENCE') return 'secondary';
  if (action === 'BOOTSTRAP_ADMIN' || action === 'CREATE_ADMIN') return 'default';
  return 'outline';
}

function AuditLogsClientInner() {
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [actorId, setActorId] = useState('');
  const [actionFilter, setActionFilter] = useState('');
  const [selectedLog, setSelectedLog] = useState<AuditLogRow | null>(null);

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
    storageKey: 'attendance-app:table:audit-logs',
    defaultPage: 1,
    defaultPageSize: 15,
    defaultSorting: DEFAULT_SORTING,
    validSortIds: VALID_SORT_IDS,
    validHideableColumnIds: VALID_HIDEABLE_COLUMNS,
  });

  const activeSort = sorting[0];
  const sortBy: AuditLogSortKey =
    (activeSort ? SORT_KEY_MAP[activeSort.id] : undefined) ?? 'createdAt';
  const sortDir: 'asc' | 'desc' = activeSort?.desc === false ? 'asc' : 'desc';

  const { data, isPending, isFetching, isError, error, refetch } = useQuery({
    queryKey: [
      'audit-logs',
      {
        fromDate,
        toDate,
        actorId,
        actionFilter,
        page,
        pageSize,
        sortBy,
        sortDir,
        search: debouncedSearch,
      },
    ],
    queryFn: ({ signal }) =>
      fetchApiJson<AuditLogsApiResponse>(
        '/api/audit-logs',
        {
          from: fromDate,
          to: toDate,
          actorId,
          action: actionFilter,
          page,
          pageSize,
          sortBy,
          sortDir,
          search: debouncedSearch,
        },
        signal
      ),
    placeholderData: keepPreviousData,
  });

  const listData: AuditLogsApiResponse = data ?? {
    rows: [],
    admins: [],
    page,
    pageSize,
    totalCount: 0,
    totalPages: 1,
    stats: {
      totalCount: 0,
      todayCount: 0,
      biometricEventsCount: 0,
      overrideEventsCount: 0,
    },
  };

  const hasActiveFilters = Boolean(fromDate || toDate || actorId || actionFilter);

  const clearFilters = () => {
    setFromDate('');
    setToDate('');
    setActorId('');
    setActionFilter('');
    setPage(1);
  };

  const adminFilterItems = useMemo(
    () => ({
      ALL: 'All admins',
      ...Object.fromEntries(listData.admins.map((a) => [String(a.id), `${a.name} (${a.email})`])),
    }),
    [listData.admins]
  );

  const columns = useMemo<ColumnDef<AuditLogRow>[]>(
    () => [
      {
        id: 'createdAt',
        accessorKey: 'createdAtIso',
        enableHiding: false,
        header: () => (
          <>
            <Clock className="size-4 shrink-0" />
            <span>Timestamp</span>
          </>
        ),
        cell: ({ row }) => {
          const iso = row.original.createdAtIso;
          if (!iso) return <span className="text-sm text-muted-foreground">—</span>;
          const m = moment(iso);
          return (
            <div className="min-w-0 tabular-nums">
              <div className="text-sm text-foreground">{formatShortDate(iso)}</div>
              <div className="text-xs text-muted-foreground">{m.format('HH:mm:ss')}</div>
            </div>
          );
        },
      },
      {
        id: 'action',
        accessorKey: 'action',
        enableHiding: false,
        header: () => (
          <>
            <ShieldCheck className="size-4 shrink-0" />
            <span>Action</span>
          </>
        ),
        cell: ({ row }) => (
          <Badge variant={getActionBadgeVariant(row.original.action)}>
            {ACTION_LABELS[row.original.action] ?? row.original.action}
          </Badge>
        ),
      },
      {
        id: 'actorName',
        accessorKey: 'actorName',
        header: () => (
          <>
            <UserCheck className="size-4 shrink-0" />
            <span>Admin</span>
          </>
        ),
        cell: ({ row }) => (
          <div className="min-w-0">
            <div className="truncate font-medium text-foreground">{row.original.actorName}</div>
            <div className="truncate text-xs text-muted-foreground">{row.original.actorEmail}</div>
          </div>
        ),
      },
      {
        id: 'targetType',
        accessorKey: 'targetType',
        header: () => (
          <>
            <Target className="size-4 shrink-0" />
            <span>Target</span>
          </>
        ),
        cell: ({ row }) => (
          <span className="text-sm text-muted-foreground tabular-nums">
            {row.original.targetType
              ? `${row.original.targetType}${row.original.targetId ? ` #${row.original.targetId}` : ''}`
              : '—'}
          </span>
        ),
      },
      {
        id: 'summary',
        enableSorting: false,
        header: () => (
          <>
            <FileText className="size-4 shrink-0" />
            <span>Details</span>
          </>
        ),
        cell: ({ row }) => (
          <span className="block max-w-xs truncate text-xs text-muted-foreground">
            {summarizeMetadata(row.original.metadata)}
          </span>
        ),
      },
      {
        id: 'actions',
        enableSorting: false,
        header: () => (
          <>
            <Settings2 className="size-4 shrink-0" />
            <span>Inspect</span>
          </>
        ),
        cell: ({ row }) => (
          <div className="flex w-full justify-end">
            <Button
              type="button"
              variant="outline"
              size="icon-sm"
              aria-label={`Inspect audit event #${row.original.id}`}
              onClick={() => setSelectedLog(row.original)}
            >
              <Eye className="size-4" />
            </Button>
          </div>
        ),
      },
    ],
    []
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
      label: 'Total audit events',
      value: listData.stats.totalCount,
      icon: History,
    },
    {
      label: 'Logged today',
      value: listData.stats.todayCount,
      icon: Calendar,
    },
    {
      label: 'Biometric events',
      value: listData.stats.biometricEventsCount,
      icon: ScanFace,
    },
    {
      label: 'Overrides & reviews',
      value: listData.stats.overrideEventsCount,
      icon: ShieldCheck,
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
                  <Skeleton className="h-9 w-14" />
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
          <CardTitle>Audit trail</CardTitle>
          <CardDescription>
            Read-only record of admin actions, biometric enrollments, overrides, and exports.
          </CardDescription>
          {hasActiveFilters && (
            <CardAction>
              <Button type="button" variant="outline" size="sm" onClick={clearFilters}>
                <X className="size-4" />
                <span>Clear filters</span>
              </Button>
            </CardAction>
          )}
        </CardHeader>

        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-1.5">
              <Label htmlFor="audit-from">From date</Label>
              <DatePicker
                id="audit-from"
                value={fromDate}
                placeholder="Any start date"
                onChange={(next) => {
                  setFromDate(next);
                  setPage(1);
                }}
                className="h-8"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="audit-to">To date</Label>
              <DatePicker
                id="audit-to"
                value={toDate}
                placeholder="Any end date"
                onChange={(next) => {
                  setToDate(next);
                  setPage(1);
                }}
                className="h-8"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="audit-actor">Admin</Label>
              <Select
                items={adminFilterItems}
                value={actorId || 'ALL'}
                onValueChange={(val) => {
                  setActorId(!val || val === 'ALL' ? '' : val);
                  setPage(1);
                }}
              >
                <SelectTrigger id="audit-actor" className="h-9 w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    <SelectItem value="ALL">All admins</SelectItem>
                    {listData.admins.map((a) => (
                      <SelectItem key={a.id} value={String(a.id)}>
                        {a.name} ({a.email})
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="audit-action">Action</Label>
              <Select
                items={ACTION_FILTER_OPTIONS}
                value={actionFilter || 'ALL'}
                onValueChange={(val) => {
                  setActionFilter(!val || val === 'ALL' ? '' : val);
                  setPage(1);
                }}
              >
                <SelectTrigger id="audit-action" className="h-9 w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {Object.entries(ACTION_FILTER_OPTIONS).map(([val, label]) => (
                      <SelectItem key={val} value={val}>
                        {label}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div>
            <DataTable.Toolbar
              searchValue={searchInput}
              onSearchChange={setSearchInput}
              searchPlaceholder="Search by admin, target, or metadata"
              columns={columnToggles}
              isFetching={isFetching}
              onRefresh={() => void refetch()}
            />

            {isError && (
              <Alert variant="destructive" className="mb-3">
                <AlertCircle className="size-4" />
                <AlertTitle>Unable to load audit trail</AlertTitle>
                <AlertDescription>
                  {error instanceof Error ? error.message : 'Failed to load audit logs.'}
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
                        className={header.id === 'actions' ? 'w-20 text-right' : undefined}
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
                          className={col.id === 'actions' ? 'w-20 text-right' : undefined}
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
                            <History />
                          </EmptyMedia>
                          <EmptyTitle>No audit events found</EmptyTitle>
                          <EmptyDescription>
                            {debouncedSearch || hasActiveFilters
                              ? 'Try adjusting or clearing your search and filter criteria.'
                              : 'Admin activity will appear here automatically as actions occur.'}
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
                          className={cell.column.id === 'actions' ? 'w-20 text-right' : undefined}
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
          </div>
        </CardContent>
      </Card>

      {/* Event Detail Dialog */}
      <Dialog
        open={selectedLog !== null}
        onOpenChange={(open) => {
          if (!open) setSelectedLog(null);
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Audit event #{selectedLog?.id}</DialogTitle>
            <DialogDescription>
              {selectedLog?.createdAtIso
                ? `${formatFullDate(selectedLog.createdAtIso)} at ${moment(selectedLog.createdAtIso).format('HH:mm:ss')}`
                : ''}
            </DialogDescription>
          </DialogHeader>

          {selectedLog && (
            <div className="space-y-4 text-sm">
              <div className="grid grid-cols-2 gap-3 rounded-lg border border-border bg-muted/40 p-3">
                <div>
                  <div className="text-xs text-muted-foreground">Action</div>
                  <div className="mt-1">
                    <Badge variant={getActionBadgeVariant(selectedLog.action)}>
                      {ACTION_LABELS[selectedLog.action] ?? selectedLog.action}
                    </Badge>
                  </div>
                </div>
                <div>
                  <div className="text-xs text-muted-foreground">Target</div>
                  <div className="mt-1 font-medium text-foreground">
                    {selectedLog.targetType
                      ? `${selectedLog.targetType}${selectedLog.targetId ? ` #${selectedLog.targetId}` : ''}`
                      : '—'}
                  </div>
                </div>
                <div className="col-span-2">
                  <div className="text-xs text-muted-foreground">Admin actor</div>
                  <div className="mt-0.5 font-medium text-foreground">
                    {selectedLog.actorName}{' '}
                    <span className="font-normal text-muted-foreground">
                      ({selectedLog.actorEmail})
                    </span>
                  </div>
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="text-xs font-medium text-muted-foreground">Metadata</div>
                {selectedLog.metadata && Object.keys(selectedLog.metadata).length > 0 ? (
                  <div className="divide-y divide-border rounded-lg border border-border">
                    {Object.entries(selectedLog.metadata).map(([key, val]) => (
                      <div
                        key={key}
                        className="flex items-start justify-between gap-4 px-3 py-2 text-xs"
                      >
                        <span className="font-medium text-muted-foreground">{key}</span>
                        <span className="text-right text-foreground break-all">
                          {typeof val === 'object' && val !== null
                            ? JSON.stringify(val)
                            : String(val ?? '—')}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground">No additional metadata recorded.</p>
                )}
              </div>
            </div>
          )}

          <DialogFooter>
            <DialogClose render={<Button type="button" variant="outline" />}>Close</DialogClose>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export function AuditLogsClient() {
  return (
    <Suspense fallback={null}>
      <AuditLogsClientInner />
    </Suspense>
  );
}
