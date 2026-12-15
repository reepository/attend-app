'use client';

import { type ComponentPropsWithoutRef, type ReactNode } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Columns3,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from '@/components/ui/input-group';
import {
  Popover,
  PopoverContent,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from '@/components/ui/popover';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

type DataTableProps = ComponentPropsWithoutRef<'table'>;
type DataTableHeaderProps = ComponentPropsWithoutRef<'thead'>;
type DataTableBodyProps = ComponentPropsWithoutRef<'tbody'>;
type DataTableRowProps = ComponentPropsWithoutRef<'tr'>;
type DataTableDataProps = ComponentPropsWithoutRef<'td'>;

export interface DataTableHeadProps extends ComponentPropsWithoutRef<'th'> {
  sortable?: boolean;
  sortDirection?: 'asc' | 'desc' | false;
  onSort?: (event?: unknown) => void;
}

export interface DataTableColumnToggle {
  id: string;
  label: string;
  visible: boolean;
  canHide: boolean;
  onToggle: () => void;
}

export interface DataTableToolbarProps {
  searchValue: string;
  onSearchChange: (value: string) => void;
  searchPlaceholder?: string;
  columns?: DataTableColumnToggle[];
  isFetching?: boolean;
  onRefresh?: () => void;
  rightSlot?: ReactNode;
}

export interface DataTablePaginationProps {
  page: number;
  pageSize: number;
  totalCount: number;
  totalPages: number;
  isFetching?: boolean;
  onPageChange: (page: number) => void;
  onPageSizeChange?: (pageSize: number) => void;
  pageSizeOptions?: number[];
}

function DataTableRoot({ className, children, ...props }: DataTableProps) {
  return (
    <table
      className={cn(
        'w-full rounded-lg border-separate border-spacing-0 border border-border flex flex-col overflow-hidden',
        className
      )}
      {...props}
    >
      {children}
    </table>
  );
}

export function DataTableHeader({ className, children, ...props }: DataTableHeaderProps) {
  return (
    <thead className={cn('flex w-full border-b border-border bg-muted/60', className)} {...props}>
      {children}
    </thead>
  );
}

export function DataTableHead({
  className,
  children,
  sortable = false,
  sortDirection = false,
  onSort,
  ...props
}: DataTableHeadProps) {
  const SortIcon =
    sortDirection === 'asc' ? ArrowUp : sortDirection === 'desc' ? ArrowDown : ArrowUpDown;

  return (
    <th
      className={cn(
        'relative group flex-1 line-clamp-1 flex items-center gap-1.5 truncate text-sm font-normal text-left text-muted-foreground p-2 px-4 border-r border-border last:border-r-0',
        sortable &&
          'cursor-pointer select-none hover:bg-muted/80 hover:text-foreground transition-colors',
        className
      )}
      onClick={sortable ? onSort : undefined}
      {...props}
    >
      <div className="flex items-center gap-1.5 w-full min-w-0">
        <div className="flex items-center gap-1.5 min-w-0 truncate">{children}</div>
      </div>
      {sortable && (
        <span className="pointer-events-none absolute top-0 right-0 bottom-0 aspect-square flex items-center justify-center bg-linear-to-r from-transparent via-muted/60 to-muted/60 group-hover:via-muted/80 group-hover:to-muted/80 transition-colors">
          <SortIcon
            className={cn(
              'size-3.5 shrink-0',
              sortDirection
                ? 'text-foreground'
                : 'text-muted-foreground/60 group-hover:text-foreground'
            )}
          />
        </span>
      )}
    </th>
  );
}

export function DataTableBody({ className, children, ...props }: DataTableBodyProps) {
  return (
    <tbody className={cn('', className)} {...props}>
      {children}
    </tbody>
  );
}

export function DataTableRow({ className, children, ...props }: DataTableRowProps) {
  return (
    <tr className={cn('flex w-full border-b border-border last:border-b-0', className)} {...props}>
      {children}
    </tr>
  );
}

export function DataTableData({ className, children, ...props }: DataTableDataProps) {
  return (
    <td
      className={cn(
        'flex-1 text-sm font-normal text-left flex items-center text-foreground p-2 px-4 border-r border-border last:border-r-0 hover:bg-muted/50',
        className
      )}
      {...props}
    >
      {children}
    </td>
  );
}

export function DataTableToolbar({
  searchValue,
  onSearchChange,
  searchPlaceholder = 'Search...',
  columns = [],
  isFetching = false,
  onRefresh,
  rightSlot,
}: DataTableToolbarProps) {
  return (
    <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
      <div className="flex flex-1 items-center gap-2 min-w-56">
        <InputGroup className="w-full max-w-xs">
          <InputGroupAddon align="inline-start">
            <Search />
          </InputGroupAddon>
          <InputGroupInput
            type="text"
            value={searchValue}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={searchPlaceholder}
          />
          {searchValue && (
            <InputGroupAddon align="inline-end">
              <InputGroupButton
                size="icon-xs"
                onClick={() => onSearchChange('')}
                aria-label="Clear search"
              >
                <X />
              </InputGroupButton>
            </InputGroupAddon>
          )}
        </InputGroup>

        {onRefresh && (
          <Button
            variant="outline"
            size="icon"
            onClick={onRefresh}
            disabled={isFetching}
            aria-label="Refresh table data"
            title="Refresh"
          >
            <RefreshCw className={cn(isFetching && 'animate-spin')} />
          </Button>
        )}
      </div>

      <div className="flex items-center gap-2">
        {rightSlot}

        {columns.length > 0 && (
          <Popover>
            <PopoverTrigger render={<Button variant="outline" />}>
              <Columns3 data-icon="inline-start" />
              Columns
            </PopoverTrigger>

            <PopoverContent align="end" className="w-48">
              <PopoverHeader>
                <PopoverTitle>Toggle columns</PopoverTitle>
              </PopoverHeader>
              <div className="flex flex-col gap-1">
                {columns.map((col) => (
                  <label
                    key={col.id}
                    className={cn(
                      'flex items-center gap-2 rounded-md px-2 py-1.5 text-sm text-foreground hover:bg-muted cursor-pointer',
                      !col.canHide && 'opacity-50 cursor-not-allowed'
                    )}
                  >
                    <Checkbox
                      checked={col.visible}
                      disabled={!col.canHide}
                      onCheckedChange={() => col.onToggle()}
                    />
                    <span className="truncate">{col.label}</span>
                  </label>
                ))}
              </div>
            </PopoverContent>
          </Popover>
        )}
      </div>
    </div>
  );
}

export function DataTablePagination({
  page,
  pageSize,
  totalCount,
  totalPages,
  isFetching = false,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions = [10, 20, 50],
}: DataTablePaginationProps) {
  const startRow = totalCount === 0 ? 0 : (page - 1) * pageSize + 1;
  const endRow = Math.min(totalCount, page * pageSize);

  return (
    <div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-sm text-muted-foreground">
      <div>
        Showing {startRow}–{endRow} of {totalCount}
      </div>

      <div className="flex items-center gap-3">
        {onPageSizeChange && (
          <div className="flex items-center gap-2 text-sm text-foreground">
            <span>Rows</span>
            <Select
              value={String(pageSize)}
              onValueChange={(value) => {
                if (value) onPageSizeChange(Number(value));
              }}
            >
              <SelectTrigger size="sm" aria-label="Rows per page">
                <SelectValue />
              </SelectTrigger>
              <SelectContent align="end">
                <SelectGroup>
                  {pageSizeOptions.map((size) => (
                    <SelectItem key={size} value={String(size)}>
                      {size}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </div>
        )}

        <div className="flex items-center gap-1.5">
          <Button
            variant="outline"
            size="sm"
            disabled={page <= 1 || isFetching}
            onClick={() => onPageChange(page - 1)}
          >
            <ChevronLeft data-icon="inline-start" />
            Prev
          </Button>

          <span className="px-2 text-sm font-medium text-foreground tabular-nums">
            Page {page} / {totalPages}
          </span>

          <Button
            variant="outline"
            size="sm"
            disabled={page >= totalPages || isFetching}
            onClick={() => onPageChange(page + 1)}
          >
            Next
            <ChevronRight data-icon="inline-end" />
          </Button>
        </div>
      </div>
    </div>
  );
}

export const DataTable = Object.assign(DataTableRoot, {
  Header: DataTableHeader,
  Head: DataTableHead,
  Body: DataTableBody,
  Row: DataTableRow,
  Data: DataTableData,
  Toolbar: DataTableToolbar,
  Pagination: DataTablePagination,
});
