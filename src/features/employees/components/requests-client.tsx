'use client';

import { Suspense, useMemo, useState } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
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
  Check,
  CheckCircle2,
  Clock,
  FileText,
  Inbox,
  MoreHorizontal,
  Settings2,
  Tag,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import type {
  AdminRequestRow,
  AdminRequestsApiResponse,
  AdminRequestSortKey,
} from '@/app/api/requests/route';
import { reviewEmployeeRequest } from '@/features/employees/actions/requests';
import { useTableStorageState } from '@/hooks/use-table-storage-state';
import { fetchApiJson } from '@/lib/api-client';
import { formatFullDate, formatShortDate } from '@/lib/date';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Banner, BannerDescription, BannerTitle } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { DataTable, type DataTableColumnToggle } from '@/components/ui/data-table';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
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

const STATUS_OPTIONS: Record<string, string> = {
  ALL: 'All statuses',
  PENDING: 'Pending',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
};

const TYPE_OPTIONS: Record<string, string> = {
  ALL: 'All types',
  WFH: 'Work From Home',
  LEAVE: 'Annual / Personal Leave',
  SICK: 'Sick Leave',
};

const TYPE_BADGE: Record<'WFH' | 'LEAVE' | 'SICK', string> = {
  WFH: 'WFH',
  LEAVE: 'Leave',
  SICK: 'Sick',
};

const COLUMN_LABELS: Record<string, string> = {
  employeeName: 'Employee',
  type: 'Type',
  startDate: 'Dates',
  reason: 'Reason',
  status: 'Status',
  actions: 'Actions',
};

const SORT_KEY_MAP: Record<string, AdminRequestSortKey> = {
  employeeName: 'employeeName',
  type: 'type',
  startDate: 'startDate',
  status: 'status',
};

const DEFAULT_SORTING: SortingState = [{ id: 'startDate', desc: true }];
const VALID_SORT_IDS = Object.keys(SORT_KEY_MAP);
const VALID_HIDEABLE_COLUMNS = Object.keys(COLUMN_LABELS).filter(
  (id) => id !== 'employeeName' && id !== 'actions'
);

function RequestsClientInner() {
  const qc = useQueryClient();
  const [statusFilter, setStatusFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [busyId, setBusyId] = useState<number | null>(null);
  const [banner, setBanner] = useState<{ text: string; isError?: boolean } | null>(null);
  const [pendingReview, setPendingReview] = useState<{
    row: AdminRequestRow;
    decision: 'APPROVED' | 'REJECTED';
  } | null>(null);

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
    storageKey: 'attendance-app:table:requests',
    defaultPage: 1,
    defaultPageSize: 10,
    defaultSorting: DEFAULT_SORTING,
    validSortIds: VALID_SORT_IDS,
    validHideableColumnIds: VALID_HIDEABLE_COLUMNS,
  });

  const activeSort = sorting[0];
  const sortBy: AdminRequestSortKey =
    (activeSort ? SORT_KEY_MAP[activeSort.id] : undefined) ?? 'createdAt';
  const sortDir: 'asc' | 'desc' = activeSort?.desc === false ? 'asc' : 'desc';

  const { data, isPending, isFetching, isError, error, refetch } = useQuery({
    queryKey: [
      'admin-requests',
      { statusFilter, typeFilter, page, pageSize, sortBy, sortDir, search: debouncedSearch },
    ],
    queryFn: ({ signal }) =>
      fetchApiJson<AdminRequestsApiResponse>(
        '/api/requests',
        {
          status: statusFilter,
          type: typeFilter,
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

  const listData: AdminRequestsApiResponse = data ?? {
    rows: [],
    page,
    pageSize,
    totalCount: 0,
    totalPages: 1,
    stats: {
      totalCount: 0,
      pendingCount: 0,
      approvedCount: 0,
      rejectedCount: 0,
    },
  };

  const handleReview = async (row: AdminRequestRow, decision: 'APPROVED' | 'REJECTED') => {
    setBusyId(row.id);
    setBanner(null);
    const { data: resData, error: actionError } = await reviewEmployeeRequest({
      requestId: row.id,
      decision,
    });
    setBusyId(null);

    if (actionError || !resData) {
      setBanner({ text: actionError?.message ?? 'Failed to review request.', isError: true });
      return;
    }

    const effectText =
      decision === 'APPROVED' && resData.affectedShiftsCount > 0
        ? row.type === 'WFH'
          ? ` Updated ${resData.affectedShiftsCount} scheduled ${resData.affectedShiftsCount === 1 ? 'shift' : 'shifts'} to WFH.`
          : ` Marked ${resData.affectedShiftsCount} scheduled ${resData.affectedShiftsCount === 1 ? 'shift' : 'shifts'} as excused.`
        : '';

    setBanner({
      text: `${decision === 'APPROVED' ? 'Approved' : 'Rejected'} ${row.employeeName}'s ${TYPE_BADGE[row.type]} request.${effectText}`,
    });

    await Promise.all([
      qc.invalidateQueries({ queryKey: ['admin-requests'] }),
      qc.invalidateQueries({ queryKey: ['weekly-schedule'] }),
      qc.invalidateQueries({ queryKey: ['assigned-shifts'] }),
      qc.invalidateQueries({ queryKey: ['attendance-logs'] }),
      qc.invalidateQueries({ queryKey: ['today-roster'] }),
    ]);
  };

  const columns = useMemo<ColumnDef<AdminRequestRow>[]>(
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
        cell: ({ row }) => (
          <div className="min-w-0">
            <div className="truncate font-medium text-foreground">{row.original.employeeName}</div>
            <div className="text-xs text-muted-foreground tabular-nums">
              {row.original.employeeCode}
            </div>
          </div>
        ),
      },
      {
        id: 'type',
        accessorKey: 'type',
        header: () => (
          <>
            <Tag className="size-4 shrink-0" />
            <span>Type</span>
          </>
        ),
        cell: ({ row }) => <Badge variant="outline">{TYPE_BADGE[row.original.type]}</Badge>,
      },
      {
        id: 'startDate',
        accessorKey: 'startDate',
        header: () => (
          <>
            <Calendar className="size-4 shrink-0" />
            <span>Dates</span>
          </>
        ),
        cell: ({ row }) => (
          <span className="text-sm text-foreground tabular-nums">
            {row.original.startDate === row.original.endDate
              ? formatShortDate(row.original.startDate)
              : `${formatShortDate(row.original.startDate)} – ${formatShortDate(row.original.endDate)}`}
          </span>
        ),
      },
      {
        id: 'reason',
        enableSorting: false,
        header: () => (
          <>
            <FileText className="size-4 shrink-0" />
            <span>Reason</span>
          </>
        ),
        cell: ({ row }) => (
          <span className="block max-w-xs truncate text-sm text-muted-foreground">
            {row.original.reason}
          </span>
        ),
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
          const s = row.original.status;
          return (
            <div className="space-y-0.5">
              <Badge
                variant={s === 'APPROVED' ? 'default' : s === 'REJECTED' ? 'destructive' : 'secondary'}
                className="capitalize"
              >
                {s.toLowerCase()}
              </Badge>
              {row.original.reviewedByName && (
                <div className="text-xs text-muted-foreground">
                  by {row.original.reviewedByName}
                </div>
              )}
            </div>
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
          const isPendingRow = item.status === 'PENDING';
          const isBusy = busyId === item.id;

          return (
            <div className="flex w-full justify-end">
              {isPendingRow ? (
                <DropdownMenu>
                  <DropdownMenuTrigger
                    render={
                      <Button
                        type="button"
                        variant="outline"
                        size="icon-sm"
                        aria-label={`Actions for ${item.employeeName}'s request`}
                        disabled={isBusy}
                      />
                    }
                  >
                    <MoreHorizontal className="size-4" />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-44">
                    <DropdownMenuItem
                      disabled={isBusy}
                      onClick={() => setPendingReview({ row: item, decision: 'APPROVED' })}
                    >
                      <CheckCircle2 className="size-4 text-emerald-600" />
                      <span>Approve</span>
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      disabled={isBusy}
                      variant="destructive"
                      onClick={() => setPendingReview({ row: item, decision: 'REJECTED' })}
                    >
                      <XCircle className="size-4" />
                      <span>Reject</span>
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              ) : (
                <span className="text-xs text-muted-foreground">Reviewed</span>
              )}
            </div>
          );
        },
      },
    ],
    [busyId]
  );

  const table = useReactTable({
    data: listData.rows,
    columns,
    state: { sorting, columnVisibility },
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
  const hasFilters = Boolean(statusFilter || typeFilter);

  const stats = [
    { label: 'Total requests', value: listData.stats.totalCount, icon: Inbox },
    { label: 'Pending review', value: listData.stats.pendingCount, icon: Clock },
    { label: 'Approved', value: listData.stats.approvedCount, icon: CheckCircle2 },
    { label: 'Rejected', value: listData.stats.rejectedCount, icon: XCircle },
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
          <CardTitle>Employee requests</CardTitle>
          <CardDescription>
            Review WFH, leave, and sick requests submitted from personal employee links.
          </CardDescription>
          {hasFilters && (
            <CardAction>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setStatusFilter('');
                  setTypeFilter('');
                  setPage(1);
                }}
              >
                <X className="size-4" />
                <span>Clear filters</span>
              </Button>
            </CardAction>
          )}
        </CardHeader>

        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 max-w-md">
            <div className="space-y-1.5">
              <Label htmlFor="req-filter-status">Status</Label>
              <Select
                items={STATUS_OPTIONS}
                value={statusFilter || 'ALL'}
                onValueChange={(val) => {
                  setStatusFilter(!val || val === 'ALL' ? '' : val);
                  setPage(1);
                }}
              >
                <SelectTrigger id="req-filter-status" className="h-9 w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {Object.entries(STATUS_OPTIONS).map(([val, label]) => (
                      <SelectItem key={val} value={val}>
                        {label}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="req-filter-type">Type</Label>
              <Select
                items={TYPE_OPTIONS}
                value={typeFilter || 'ALL'}
                onValueChange={(val) => {
                  setTypeFilter(!val || val === 'ALL' ? '' : val);
                  setPage(1);
                }}
              >
                <SelectTrigger id="req-filter-type" className="h-9 w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {Object.entries(TYPE_OPTIONS).map(([val, label]) => (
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
              searchPlaceholder="Search by employee, ID, or reason"
              columns={columnToggles}
              isFetching={isFetching}
              onRefresh={() => void refetch()}
            />

            {banner && (
              <Banner
                variant={banner.isError ? 'destructive' : 'default'}
                onClose={() => setBanner(null)}
                className="mb-3"
              >
                {banner.isError ? (
                  <AlertCircle className="size-4" />
                ) : (
                  <CheckCircle2 className="size-4" />
                )}
                <BannerTitle>{banner.isError ? 'Action failed' : 'Updated'}</BannerTitle>
                <BannerDescription>{banner.text}</BannerDescription>
              </Banner>
            )}

            {isError && (
              <Alert variant="destructive" className="mb-3">
                <AlertCircle className="size-4" />
                <AlertTitle>Unable to load requests</AlertTitle>
                <AlertDescription>
                  {error instanceof Error ? error.message : 'Failed to load employee requests.'}
                </AlertDescription>
              </Alert>
            )}

            <DataTable>
              <DataTable.Header>
                {table.getHeaderGroups().map((hg) => (
                  <DataTable.Row key={hg.id}>
                    {hg.headers.map((header) => (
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
                  Array.from({ length: pageSize }).map((_, idx) => (
                    <DataTable.Row key={`skeleton-${idx}`}>
                      {table.getVisibleLeafColumns().map((col) => (
                        <DataTable.Data
                          key={`${idx}-${col.id}`}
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
                            <Inbox />
                          </EmptyMedia>
                          <EmptyTitle>No requests found</EmptyTitle>
                          <EmptyDescription>
                            {debouncedSearch || hasFilters
                              ? 'Try clearing your search or status filter.'
                              : 'WFH, leave, and sick requests submitted by employees will appear here.'}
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

      <ConfirmDialog
        open={pendingReview !== null}
        onOpenChange={(open) => {
          if (!open) setPendingReview(null);
        }}
        title={
          pendingReview?.decision === 'APPROVED'
            ? `Approve ${pendingReview.row.type} request?`
            : `Reject ${pendingReview?.row.type ?? ''} request?`
        }
        description={
          pendingReview
            ? pendingReview.decision === 'APPROVED'
              ? pendingReview.row.type === 'WFH'
                ? `Approve WFH for ${pendingReview.row.employeeName} (${formatFullDate(pendingReview.row.startDate)}${pendingReview.row.endDate !== pendingReview.row.startDate ? ` to ${formatFullDate(pendingReview.row.endDate)}` : ''})? Matching scheduled shifts will automatically switch to WFH / offsite allowed.`
                : `Approve ${pendingReview.row.type.toLowerCase()} for ${pendingReview.row.employeeName} (${formatFullDate(pendingReview.row.startDate)}${pendingReview.row.endDate !== pendingReview.row.startDate ? ` to ${formatFullDate(pendingReview.row.endDate)}` : ''})? Matching scheduled shifts will automatically be marked as Excused.`
              : `Reject ${pendingReview.row.employeeName}'s ${pendingReview.row.type} request? Their scheduled shifts will remain unchanged.`
            : ''
        }
        confirmLabel={pendingReview?.decision === 'APPROVED' ? 'Approve request' : 'Reject request'}
        variant={pendingReview?.decision === 'REJECTED' ? 'destructive' : 'default'}
        pending={busyId !== null}
        onConfirm={async () => {
          if (!pendingReview) return;
          const { row, decision } = pendingReview;
          setPendingReview(null);
          await handleReview(row, decision);
        }}
      />
    </div>
  );
}

export function RequestsClient() {
  return (
    <Suspense fallback={null}>
      <RequestsClientInner />
    </Suspense>
  );
}

