'use client';

import { Suspense, useCallback, useMemo, useState, type FormEvent } from 'react';
import {
  keepPreviousData,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import {
  toggleArchiveShiftTemplate,
  updateShiftTemplate,
} from '@/features/shifts/actions/shifts';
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
  Clock,
  Hourglass,
  MoreHorizontal,
  Pencil,
  Settings2,
  Timer,
} from 'lucide-react';
import type {
  ShiftTemplateRow,
  ShiftTemplatesResponse,
  ShiftTemplateSortKey,
} from '@/features/shifts/services/shifts-directory';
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
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import { Skeleton } from '@/components/ui/skeleton';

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

const VALID_SORT_IDS = Object.keys(SORT_KEY_MAP);
const VALID_HIDEABLE_COLUMNS = Object.keys(COLUMN_LABELS).filter(
  (id) => id !== 'name' && id !== 'actions'
);

function ShiftTemplatesDataTableInner({
  initialData,
}: {
  initialData?: ShiftTemplatesResponse;
}) {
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
    storageKey: 'attendance-app:table:shift-templates',
    defaultPage: initialData?.page ?? 1,
    defaultPageSize: initialData?.pageSize ?? 10,
    validSortIds: VALID_SORT_IDS,
    validHideableColumnIds: VALID_HIDEABLE_COLUMNS,
  });
  const [busyId, setBusyId] = useState<number | null>(null);
  const [pendingArchive, setPendingArchive] = useState<ShiftTemplateRow | null>(null);
  const [editingShift, setEditingShift] = useState<ShiftTemplateRow | null>(null);
  const [editName, setEditName] = useState('');
  const [editStartTime, setEditStartTime] = useState('08:00');
  const [editEndTime, setEditEndTime] = useState('17:00');
  const [editGraceLateMinutes, setEditGraceLateMinutes] = useState('5');
  const [editCrossesMidnight, setEditCrossesMidnight] = useState(false);
  const [updateUpcomingSchedules, setUpdateUpcomingSchedules] = useState(false);
  const [editPending, setEditPending] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [actionBanner, setActionBanner] = useState<{
    text: string;
    isError?: boolean;
  } | null>(null);

  const openEditDialog = (shift: ShiftTemplateRow) => {
    setEditingShift(shift);
    setEditName(shift.name);
    setEditStartTime(shift.startTime);
    setEditEndTime(shift.endTime);
    setEditGraceLateMinutes(String(shift.graceLateMinutes));
    setEditCrossesMidnight(shift.crossesMidnight);
    setUpdateUpcomingSchedules(false);
    setEditError(null);
  };

  const handleEditSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!editingShift) return;

    setEditPending(true);
    setEditError(null);

    const formData = new FormData();
    formData.set('shiftId', String(editingShift.id));
    formData.set('name', editName);
    formData.set('startTime', editStartTime);
    formData.set('endTime', editEndTime);
    formData.set('graceLateMinutes', editGraceLateMinutes);
    if (editCrossesMidnight) {
      formData.set('crossesMidnight', 'true');
    }
    if (updateUpcomingSchedules) {
      formData.set('updateUpcomingSchedules', 'true');
    }

    const { data, error } = await updateShiftTemplate(formData);
    setEditPending(false);

    if (error || !data) {
      setEditError(error?.message ?? 'Failed to update shift template.');
      return;
    }

    setEditingShift(null);
    setActionBanner({
      text:
        data.updatedSchedulesCount > 0
          ? `Updated "${data.shift.name}" and recalculated ${data.updatedSchedulesCount} upcoming scheduled ${data.updatedSchedulesCount === 1 ? 'shift' : 'shifts'}.`
          : `Updated shift template "${data.shift.name}".`,
    });

    await Promise.all([
      qc.invalidateQueries({ queryKey: ['shift-templates'] }),
      qc.invalidateQueries({ queryKey: ['weekly-schedule'] }),
      qc.invalidateQueries({ queryKey: ['assigned-shifts'] }),
      qc.invalidateQueries({ queryKey: ['today-roster'] }),
      qc.invalidateQueries({ queryKey: ['attendance-logs'] }),
    ]);
  };

  const activeSort = sorting[0];
  const sortBy: ShiftTemplateSortKey =
    (activeSort ? SORT_KEY_MAP[activeSort.id] : undefined) ?? 'id';
  const sortDir: 'asc' | 'desc' = activeSort?.desc ? 'desc' : 'asc';

  const isInitialQuery =
    Boolean(initialData) &&
    page === initialData?.page &&
    pageSize === initialData?.pageSize &&
    sortBy === 'id' &&
    sortDir === 'asc' &&
    debouncedSearch === '';

  const { data, isPending, isFetching, isError, error, refetch } = useQuery({
    queryKey: [
      'shift-templates',
      { page, pageSize, sortBy, sortDir, search: debouncedSearch },
    ],
    queryFn: ({ signal }) =>
      fetchApiJson<ShiftTemplatesResponse>(
        '/api/shifts/templates',
        { page, pageSize, sortBy, sortDir, search: debouncedSearch },
        signal
      ),
    initialData: isInitialQuery ? initialData : undefined,
    placeholderData: keepPreviousData,
  });

  const listData: ShiftTemplatesResponse = data ??
    initialData ?? {
      rows: [],
      page,
      pageSize,
      totalCount: 0,
      totalPages: 1,
    };

  const handleToggleArchive = useCallback(
    async (shift: ShiftTemplateRow) => {
      setBusyId(shift.id);
      setActionBanner(null);
      const res = await toggleArchiveShiftTemplate(shift.id, !shift.isArchived);
      setBusyId(null);
      if (res.error) {
        setActionBanner({ text: res.error.message, isError: true });
        return;
      }
      setActionBanner({
        text: `${shift.isArchived ? 'Restored' : 'Archived'} shift template "${shift.name}".`,
      });
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['shift-templates'] }),
        qc.invalidateQueries({ queryKey: ['shift-stats'] }),
      ]);
    },
    [qc]
  );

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
              <Badge variant="secondary">Crosses midnight</Badge>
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
          const shift = row.original;
          const isBusy = busyId === shift.id;

          return (
            <div className="flex justify-end w-full">
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <Button
                      type="button"
                      variant="outline"
                      size="icon-sm"
                      aria-label={`Actions for ${shift.name}`}
                      disabled={isBusy}
                    />
                  }
                >
                  <MoreHorizontal className="size-4" />
                </DropdownMenuTrigger>

                <DropdownMenuContent align="end" className="w-40">
                  <DropdownMenuItem
                    disabled={isBusy}
                    onClick={() => openEditDialog(shift)}
                  >
                    <Pencil className="size-4 text-muted-foreground" />
                    <span>Edit</span>
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    disabled={isBusy}
                    variant={!shift.isArchived ? 'destructive' : 'default'}
                    onClick={() => {
                      if (!shift.isArchived) {
                        setPendingArchive(shift);
                      } else {
                        void handleToggleArchive(shift);
                      }
                    }}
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
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          );
        },
      },
    ],
    [busyId, handleToggleArchive]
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
          <AlertTitle>Unable to load shift templates</AlertTitle>
          <AlertDescription>
            {error instanceof Error
              ? error.message
              : 'Failed to load shift templates.'}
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
                  className={
                    header.id === 'actions' ? 'w-24 text-right' : undefined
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
          {isPending ? (
            Array.from({ length: pageSize }).map((_, rowIdx) => (
              <DataTable.Row key={`skeleton-${rowIdx}`}>
                {table.getVisibleLeafColumns().map((col) => (
                  <DataTable.Data
                    key={`${rowIdx}-${col.id}`}
                    className={
                      col.id === 'actions' ? 'w-24 text-right' : undefined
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
                className="justify-center p-0 hover:bg-transparent"
              >
                <Empty>
                  <EmptyHeader>
                    <EmptyMedia variant="icon">
                      <Hourglass />
                    </EmptyMedia>
                    <EmptyTitle>
                      {debouncedSearch
                        ? 'No matching shift templates'
                        : 'No shift templates created yet'}
                    </EmptyTitle>
                    <EmptyDescription>
                      {debouncedSearch
                        ? `No shift templates matching "${debouncedSearch}" were found.`
                        : 'Click "New shift template" above to define your first shift schedule.'}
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
                    className={
                      cell.column.id === 'actions'
                        ? 'w-24 text-right'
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
        onPageSizeChange={setPageSize}
      />

      <Dialog
        open={editingShift !== null}
        onOpenChange={(open) => {
          if (!open && !editPending) {
            setEditingShift(null);
            setEditError(null);
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Edit shift template</DialogTitle>
            <DialogDescription>
              Update the shift name, working hours, or late grace period.
            </DialogDescription>
          </DialogHeader>

          {editError && (
            <Alert variant="destructive">
              <AlertCircle />
              <AlertTitle>Unable to update template</AlertTitle>
              <AlertDescription>{editError}</AlertDescription>
            </Alert>
          )}

          <form
            id="editShiftTemplateForm"
            onSubmit={handleEditSubmit}
            className="space-y-4"
          >
            <div className="space-y-2">
              <Label htmlFor="edit-shift-name">Shift name</Label>
              <Input
                id="edit-shift-name"
                type="text"
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                placeholder="Morning Shift"
                required
                minLength={2}
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label htmlFor="edit-startTime">Start time</Label>
                <Input
                  id="edit-startTime"
                  type="time"
                  value={editStartTime}
                  onChange={(e) => setEditStartTime(e.target.value)}
                  className="scheme-light dark:scheme-dark"
                  required
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="edit-endTime">End time</Label>
                <Input
                  id="edit-endTime"
                  type="time"
                  value={editEndTime}
                  onChange={(e) => setEditEndTime(e.target.value)}
                  className="scheme-light dark:scheme-dark"
                  required
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="edit-graceLateMinutes">Late grace period (minutes)</Label>
              <Input
                id="edit-graceLateMinutes"
                type="number"
                min={0}
                max={120}
                value={editGraceLateMinutes}
                onChange={(e) => setEditGraceLateMinutes(e.target.value)}
                required
              />
            </div>

            <div className="space-y-2.5 pt-1">
              <label
                htmlFor="edit-crossesMidnight"
                className="flex items-start gap-2.5 text-sm text-foreground cursor-pointer select-none"
              >
                <Checkbox
                  id="edit-crossesMidnight"
                  checked={editCrossesMidnight}
                  onCheckedChange={(checked) => setEditCrossesMidnight(checked === true)}
                  className="mt-0.5"
                />
                <span>Crosses midnight (ends on the next day)</span>
              </label>

              <label
                htmlFor="edit-updateUpcomingSchedules"
                className="flex items-start gap-2.5 text-sm text-foreground cursor-pointer select-none"
              >
                <Checkbox
                  id="edit-updateUpcomingSchedules"
                  checked={updateUpcomingSchedules}
                  onCheckedChange={(checked) => setUpdateUpcomingSchedules(checked === true)}
                  className="mt-0.5"
                />
                <span className="flex flex-col gap-0.5">
                  <span>Also update upcoming scheduled shifts</span>
                  <span className="text-xs text-muted-foreground">
                    Recalculates start/end times for today and future shifts that have not been clocked in yet. Past attendance records are never changed.
                  </span>
                </span>
              </label>
            </div>
          </form>

          <DialogFooter>
            <DialogClose
              render={<Button type="button" variant="outline" disabled={editPending} />}
            >
              Cancel
            </DialogClose>
            <Button type="submit" form="editShiftTemplateForm" disabled={editPending}>
              {editPending ? 'Saving...' : 'Save changes'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={pendingArchive !== null}
        onOpenChange={(open) => {
          if (!open) setPendingArchive(null);
        }}
        title="Archive shift template?"
        description={
          pendingArchive
            ? `Archiving "${pendingArchive.name}" hides it from future shift assignments. Existing scheduled shifts are unaffected.`
            : ''
        }
        confirmLabel="Archive template"
        variant="destructive"
        pending={busyId !== null}
        onConfirm={async () => {
          if (!pendingArchive) return;
          const target = pendingArchive;
          setPendingArchive(null);
          await handleToggleArchive(target);
        }}
      />
    </div>
  );
}

export default function ShiftTemplatesDataTable({
  initialData,
}: {
  initialData?: ShiftTemplatesResponse;
}) {
  return (
    <Suspense fallback={null}>
      <ShiftTemplatesDataTableInner initialData={initialData} />
    </Suspense>
  );
}

