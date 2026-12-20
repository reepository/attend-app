'use client';

import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import moment from 'moment';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  Home,
  MapPin,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  assignEmployeeShiftsBulk,
  copyPreviousWeekShifts,
  deleteEmployeeShift,
  updateEmployeeShiftLocation,
} from '@/features/shifts/actions/shifts';
import type {
  WeeklyEmployeeRow,
  WeeklyScheduleResponse,
  WeeklyShiftItem,
} from '@/features/shifts/services/weekly-schedule';
import { fetchApiJson } from '@/lib/api-client';
import { formatFullDate } from '@/lib/date';
import { cn } from '@/lib/utils';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Banner, BannerDescription, BannerTitle } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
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
  ContextMenu,
  ContextMenuContent,
  ContextMenuGroup,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from '@/components/ui/context-menu';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from '@/components/ui/input-group';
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Separator } from '@/components/ui/separator';

function formatWeekRangeLabel(weekStart: string, weekEnd: string): string {
  const start = moment(weekStart, 'YYYY-MM-DD', true);
  const end = moment(weekEnd, 'YYYY-MM-DD', true);
  if (!start.isValid() || !end.isValid()) return `${weekStart} – ${weekEnd}`;
  if (start.year() === end.year() && start.month() === end.month()) {
    return `${start.format('D')} – ${end.format('D MMM YYYY')}`;
  }
  if (start.year() === end.year()) {
    return `${start.format('D MMM')} – ${end.format('D MMM YYYY')}`;
  }
  return `${start.format('D MMM YYYY')} – ${end.format('D MMM YYYY')}`;
}

function getMondayOf(isoDate: string): string {
  const m = moment(isoDate, 'YYYY-MM-DD', true);
  return m.isValid() ? m.startOf('isoWeek').format('YYYY-MM-DD') : isoDate;
}

export default function WeeklyScheduleMatrix({ defaultTodayStr }: { defaultTodayStr: string }) {
  const qc = useQueryClient();
  const currentWeekMonday = useMemo(() => getMondayOf(defaultTodayStr), [defaultTodayStr]);

  const [weekStart, setWeekStart] = useState<string>(currentWeekMonday);
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [departmentFilter, setDepartmentFilter] = useState('');

  const [busyShiftId, setBusyShiftId] = useState<number | null>(null);
  const [hoveredCell, setHoveredCell] = useState<{ empId: number; day: string } | null>(null);
  const tableWrapperRef = useRef<HTMLDivElement | null>(null);
  const [scrollShadows, setScrollShadows] = useState({ left: false, right: false });
  const [pendingDelete, setPendingDelete] = useState<{
    shift: WeeklyShiftItem;
    employeeName: string;
  } | null>(null);
  const [confirmCopyPrev, setConfirmCopyPrev] = useState(false);
  const [copyingPrev, setCopyingPrev] = useState(false);
  const [actionBanner, setActionBanner] = useState<{
    text: string;
    isError?: boolean;
  } | null>(null);

  const [quickAssignTarget, setQuickAssignTarget] = useState<{
    employee: WeeklyEmployeeRow;
    date: string;
  } | null>(null);
  const [qaShiftId, setQaShiftId] = useState('');
  const [qaLocationOverride, setQaLocationOverride] = useState<'DEFAULT' | 'OFFICE' | 'REMOTE'>(
    'DEFAULT'
  );
  const [qaAllowOvertime, setQaAllowOvertime] = useState(false);
  const [qaPending, setQaPending] = useState(false);
  const [qaError, setQaError] = useState<string | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(searchInput.trim()), 250);
    return () => clearTimeout(t);
  }, [searchInput]);

  const { data, isPending, isFetching, isError, error, refetch } = useQuery({
    queryKey: [
      'weekly-schedule',
      { weekStart, search: debouncedSearch, department: departmentFilter },
    ],
    queryFn: ({ signal }) =>
      fetchApiJson<WeeklyScheduleResponse>(
        '/api/shifts/weekly',
        { weekStart, search: debouncedSearch, department: departmentFilter },
        signal
      ),
    placeholderData: keepPreviousData,
  });

  const days = useMemo(() => {
    if (data?.days?.length === 7) return data.days;
    const cursor = moment(weekStart, 'YYYY-MM-DD', true);
    return Array.from({ length: 7 }, (_, i) => cursor.clone().add(i, 'days').format('YYYY-MM-DD'));
  }, [data?.days, weekStart]);

  const todayStr = data?.todayStr ?? defaultTodayStr;
  const employees = data?.employees ?? [];
  const activeTemplates = data?.activeTemplates ?? [];
  const holidaysByDate = data?.holidaysByDate ?? {};
  const departments = data?.departments ?? [];

  const departmentItems = useMemo(
    () => ({
      ALL: 'All departments',
      ...Object.fromEntries(departments.map((d) => [d, d])),
    }),
    [departments]
  );

  useEffect(() => {
    const scroller = tableWrapperRef.current?.querySelector<HTMLDivElement>(
      '[data-slot="table-container"]'
    );
    if (!scroller) return;

    const updateShadows = () => {
      const left = scroller.scrollLeft > 1;
      const right = scroller.scrollLeft + scroller.clientWidth < scroller.scrollWidth - 1;
      setScrollShadows((prev) =>
        prev.left === left && prev.right === right ? prev : { left, right }
      );
    };

    updateShadows();
    scroller.addEventListener('scroll', updateShadows, { passive: true });

    const resizeObserver = new ResizeObserver(updateShadows);
    resizeObserver.observe(scroller);
    if (scroller.firstElementChild) {
      resizeObserver.observe(scroller.firstElementChild);
    }

    return () => {
      scroller.removeEventListener('scroll', updateShadows);
      resizeObserver.disconnect();
    };
  }, [employees.length, days, isPending]);

  const dayCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const d of days) counts[d] = 0;
    for (const emp of employees) {
      for (const d of days) {
        counts[d] += emp.shiftsByDate[d]?.length ?? 0;
      }
    }
    return counts;
  }, [days, employees]);

  const shiftWeek = (deltaWeeks: number) => {
    setWeekStart((prev) =>
      moment(prev, 'YYYY-MM-DD', true).add(deltaWeeks, 'weeks').format('YYYY-MM-DD')
    );
  };

  const isCurrentWeek = weekStart === currentWeekMonday;

  const invalidateScheduleQueries = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['weekly-schedule'] }),
      qc.invalidateQueries({ queryKey: ['assigned-shifts'] }),
      qc.invalidateQueries({ queryKey: ['shift-stats'] }),
      qc.invalidateQueries({ queryKey: ['today-roster'] }),
      qc.invalidateQueries({ queryKey: ['dashboard-stats'] }),
    ]);
  };

  const handleUpdateLocation = async (
    shift: WeeklyShiftItem,
    employeeName: string,
    override: 'OFFICE' | 'REMOTE' | null
  ) => {
    setBusyShiftId(shift.id);
    setActionBanner(null);
    const res = await updateEmployeeShiftLocation(shift.id, override);
    setBusyShiftId(null);

    if (res.error) {
      setActionBanner({ text: res.error.message, isError: true });
      return;
    }

    const label =
      override === 'REMOTE'
        ? 'WFH / Offsite allowed'
        : override === 'OFFICE'
          ? 'Office required'
          : 'Employee default';
    setActionBanner({
      text: `Set ${employeeName}'s shift on ${formatFullDate(shift.shiftDate)} to ${label}.`,
    });
    await invalidateScheduleQueries();
  };

  const handleCopyPreviousWeek = async () => {
    setCopyingPrev(true);
    setActionBanner(null);
    const { data: resData, error: resError } = await copyPreviousWeekShifts(days[0]);
    setCopyingPrev(false);

    if (resError || !resData) {
      setActionBanner({
        text: resError?.message ?? 'Failed to copy previous week.',
        isError: true,
      });
      return;
    }

    const skippedText =
      resData.skippedCount > 0 ? ` (${resData.skippedCount} already scheduled, skipped)` : '';
    setActionBanner({
      text: `Copied ${resData.copiedCount} ${resData.copiedCount === 1 ? 'shift' : 'shifts'} from the previous week${skippedText}.`,
    });
    await invalidateScheduleQueries();
  };

  const handleDeleteShift = async (shift: WeeklyShiftItem, employeeName: string) => {
    setBusyShiftId(shift.id);
    setActionBanner(null);
    const res = await deleteEmployeeShift(shift.id);
    setBusyShiftId(null);

    if (res.error) {
      setActionBanner({ text: res.error.message, isError: true });
      return;
    }

    setActionBanner({
      text: `Removed ${shift.shiftName} on ${formatFullDate(shift.shiftDate)} for ${employeeName}.`,
    });
    await invalidateScheduleQueries();
  };

  const openQuickAssign = (employee: WeeklyEmployeeRow, date: string) => {
    setQuickAssignTarget({ employee, date });
    setQaShiftId(activeTemplates[0] ? String(activeTemplates[0].id) : '');
    setQaLocationOverride('DEFAULT');
    setQaAllowOvertime(false);
    setQaError(null);
  };

  const handleQuickAssignSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!quickAssignTarget) return;
    if (!qaShiftId) {
      setQaError('Please select a shift template.');
      return;
    }

    setQaPending(true);
    setQaError(null);

    const formData = new FormData();
    formData.set('targetMode', 'SELECTED');
    formData.append('employeeIds', String(quickAssignTarget.employee.id));
    formData.set('shiftId', qaShiftId);
    formData.set('startDate', quickAssignTarget.date);
    formData.set('endDate', quickAssignTarget.date);
    formData.set('locationOverride', qaLocationOverride);
    if (qaAllowOvertime) {
      formData.set('allowOvertime', 'true');
    }

    const { data: resData, error: resError } = await assignEmployeeShiftsBulk(formData);
    setQaPending(false);

    if (resError || !resData) {
      setQaError(resError?.message ?? 'Failed to assign shift.');
      return;
    }

    const target = quickAssignTarget;
    setQuickAssignTarget(null);
    setActionBanner({
      text:
        resData.createdCount > 0
          ? `Assigned ${resData.shiftName} to ${target.employee.name} on ${formatFullDate(target.date)}.`
          : `${target.employee.name} already has ${resData.shiftName} on ${formatFullDate(target.date)}.`,
    });
    await invalidateScheduleQueries();
  };

  const templateSelectItems = useMemo(
    () => Object.fromEntries(activeTemplates.map((t) => [String(t.id), `${t.name} (${t.hours})`])),
    [activeTemplates]
  );

  return (
    <div className="min-w-0 space-y-3">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-1 min-w-52 max-w-sm items-center gap-2">
          <InputGroup className="h-9 flex-1 bg-background">
            <InputGroupAddon align="inline-start">
              <Search className="size-4" />
            </InputGroupAddon>
            <InputGroupInput
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search employee or ID"
              className="text-sm md:text-sm placeholder:text-sm"
            />
            {searchInput && (
              <InputGroupAddon align="inline-end">
                <InputGroupButton
                  size="icon-xs"
                  aria-label="Clear search"
                  onClick={() => setSearchInput('')}
                >
                  <X className="size-3.5" />
                </InputGroupButton>
              </InputGroupAddon>
            )}
          </InputGroup>

          <Button
            type="button"
            variant="outline"
            size="icon"
            className="h-9 w-9 shrink-0"
            onClick={() => void refetch()}
            disabled={isFetching}
            aria-label="Refresh schedule"
            title="Refresh"
          >
            <RefreshCw className={cn('size-4', isFetching && 'animate-spin')} />
          </Button>

          {departments.length > 0 && (
            <Select
              items={departmentItems}
              value={departmentFilter || 'ALL'}
              onValueChange={(val) => setDepartmentFilter(!val || val === 'ALL' ? '' : val)}
            >
              <SelectTrigger className="h-9 w-40 shrink-0" aria-label="Filter by department">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  <SelectItem value="ALL">All departments</SelectItem>
                  {departments.map((d) => (
                    <SelectItem key={d} value={d}>
                      {d}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-2">
            <div className="flex items-center h-9 text-base font-medium text-foreground tabular-nums">
              <span>{formatWeekRangeLabel(days[0], days[6])}</span>
            </div>

            <Button
              type="button"
              variant="outline"
              size="icon"
              className="h-9 w-9"
              onClick={() => shiftWeek(-1)}
              aria-label="Previous week"
            >
              <ChevronLeft className="size-4" />
            </Button>

            <Button
              type="button"
              variant="outline"
              size="icon"
              className="h-9 w-9"
              onClick={() => shiftWeek(1)}
              aria-label="Next week"
            >
              <ChevronRight className="size-4" />
            </Button>
          </div>

          <Button
            type="button"
            variant="outline"
            className="h-9"
            disabled={isCurrentWeek}
            onClick={() => setWeekStart(currentWeekMonday)}
          >
            Today
          </Button>

          <Separator orientation="vertical" className="mx-3" />

          <Button
            type="button"
            variant="outline"
            className="h-9"
            disabled={copyingPrev}
            onClick={() => setConfirmCopyPrev(true)}
          >
            <Copy className="size-4" />
            <span>Copy prev week</span>
          </Button>
        </div>
      </div>

      {actionBanner && (
        <Banner
          variant={actionBanner.isError ? 'destructive' : 'default'}
          onClose={() => setActionBanner(null)}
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
        <Alert variant="destructive">
          <AlertCircle />
          <AlertTitle>Unable to load weekly schedule</AlertTitle>
          <AlertDescription>
            {error instanceof Error ? error.message : 'Failed to load weekly schedule.'}
          </AlertDescription>
        </Alert>
      )}

      {/* Weekly Matrix */}
      <div
        ref={tableWrapperRef}
        className="relative overflow-hidden rounded-lg border border-border bg-background **:data-[slot=table-container]:scrollbar-none [&_[data-slot=table-container]::-webkit-scrollbar]:hidden"
      >
        <div
          aria-hidden="true"
          className={cn(
            'pointer-events-none absolute inset-y-0 left-44 z-30 w-6 bg-linear-to-r from-foreground/10 to-transparent transition-opacity duration-200 dark:from-black/40',
            scrollShadows.left ? 'opacity-100' : 'opacity-0'
          )}
        />
        <div
          aria-hidden="true"
          className={cn(
            'pointer-events-none absolute inset-y-0 right-0 z-30 w-8 bg-linear-to-l from-foreground/10 to-transparent transition-opacity duration-200 dark:from-black/40',
            scrollShadows.right ? 'opacity-100' : 'opacity-0'
          )}
        />
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/50 hover:bg-muted/50">
              <TableHead className="sticky left-0 z-20 h-auto w-44 min-w-44 border-r border-border px-3 py-2.5 text-sm font-medium text-foreground backdrop-blur-sm"></TableHead>
              {days.map((day) => {
                const m = moment(day, 'YYYY-MM-DD', true);
                const isToday = day === todayStr;
                const isColHovered = hoveredCell?.day === day;
                const count = dayCounts[day] ?? 0;
                const holidayName = holidaysByDate[day];

                return (
                  <TableHead
                    key={day}
                    className={cn(
                      'h-auto min-w-32 border-r border-border last:border-r-0 px-2.5 py-2.5 align-top transition-colors',
                      isToday && 'bg-muted/80',
                      isColHovered && 'bg-foreground/7 dark:bg-foreground/12'
                    )}
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="text-sm font-medium text-foreground">
                        {m.format('ddd')}, {m.format('D MMM')}
                      </span>
                      {isToday && (
                        <Badge variant="secondary" className="h-5 px-1.5 text-xs font-medium">
                          Today
                        </Badge>
                      )}
                    </div>
                    <div className="mt-0.5 text-xs font-normal text-muted-foreground tabular-nums">
                      {count} {count === 1 ? 'shift' : 'shifts'}
                    </div>
                    {holidayName && (
                      <div className="mt-1">
                        <Badge
                          variant="outline"
                          className="max-w-full truncate text-xs font-normal text-muted-foreground"
                          title={holidayName}
                        >
                          {holidayName}
                        </Badge>
                      </div>
                    )}
                  </TableHead>
                );
              })}
            </TableRow>
          </TableHeader>

          <TableBody onMouseLeave={() => setHoveredCell(null)}>
            {isPending ? (
              Array.from({ length: 4 }).map((_, rowIdx) => (
                <TableRow key={`skeleton-${rowIdx}`} className="hover:bg-transparent">
                  <TableCell className="sticky left-0 z-10 border-r border-border bg-background px-3 py-3">
                    <Skeleton className="h-4 w-28" />
                    <Skeleton className="mt-1.5 h-3.5 w-16" />
                  </TableCell>
                  {days.map((d) => (
                    <TableCell
                      key={`${rowIdx}-${d}`}
                      className="border-r border-border last:border-r-0 p-2"
                    >
                      <Skeleton className="h-14 w-full rounded-md" />
                    </TableCell>
                  ))}
                </TableRow>
              ))
            ) : employees.length === 0 ? (
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={8} className="p-0 whitespace-normal">
                  <Empty>
                    <EmptyHeader>
                      <EmptyMedia variant="icon">
                        <Users />
                      </EmptyMedia>
                      <EmptyTitle>
                        {debouncedSearch ? 'No matching employees' : 'No active employees yet'}
                      </EmptyTitle>
                      <EmptyDescription>
                        {debouncedSearch
                          ? `No active employees matching "${debouncedSearch}" were found.`
                          : 'Add employees first so you can schedule their weekly shifts.'}
                      </EmptyDescription>
                    </EmptyHeader>
                    {!debouncedSearch && (
                      <EmptyContent>
                        <Button
                          variant="outline"
                          size="sm"
                          nativeButton={false}
                          render={<Link href="/admin/employees" />}
                        >
                          Go to employees
                        </Button>
                      </EmptyContent>
                    )}
                  </Empty>
                </TableCell>
              </TableRow>
            ) : (
              employees.map((emp) => {
                const isRowHovered = hoveredCell?.empId === emp.id;

                return (
                  <TableRow key={emp.id} className="hover:bg-transparent">
                    <TableCell
                      className={cn(
                        'sticky left-0 z-10 border-r border-border bg-background px-3 py-3 align-top transition-colors',
                        isRowHovered && 'bg-muted'
                      )}
                    >
                      <div className="max-w-40 truncate text-sm font-medium text-foreground">
                        {emp.name}
                      </div>
                      <div className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                        <span className="tabular-nums">{emp.employeeCode}</span>
                        <span>·</span>
                        <span>{emp.allowOffsite ? 'Remote' : 'Office'}</span>
                      </div>
                    </TableCell>

                    {days.map((day) => {
                      const shifts = emp.shiftsByDate[day] ?? [];
                      const isToday = day === todayStr;
                      const isColHovered = hoveredCell?.day === day;
                      const isCellHovered = isRowHovered && isColHovered;

                      return (
                        <TableCell
                          key={`${emp.id}-${day}`}
                          onMouseEnter={() => setHoveredCell({ empId: emp.id, day })}
                          className={cn(
                            'group/cell border-r border-border last:border-r-0 p-1.5 align-top whitespace-normal transition-colors',
                            isToday && 'bg-emerald-100/30 dark:bg-emerald-100/10',
                            !isToday &&
                              (isColHovered || isRowHovered) &&
                              'bg-muted/70 dark:bg-muted/60',
                            isToday &&
                              (isColHovered || isRowHovered) &&
                              'bg-emerald-100/55 dark:bg-emerald-500/15',
                            isCellHovered &&
                              (isToday
                                ? 'bg-emerald-500/20 dark:bg-emerald-400/20 ring-1 ring-inset ring-emerald-500/40'
                                : 'bg-foreground/8 dark:bg-foreground/12 ring-1 ring-inset ring-foreground/20')
                          )}
                        >
                          {shifts.length === 0 ? (
                            <Button
                              type="button"
                              variant="ghost"
                              onClick={() => openQuickAssign(emp, day)}
                              aria-label={`Assign shift to ${emp.name} on ${formatFullDate(day)}`}
                              className="h-17.5 w-full border border-dashed border-transparent text-muted-foreground opacity-0 transition-opacity hover:border-border hover:bg-muted/50 hover:text-foreground group-hover/cell:opacity-100 focus-visible:opacity-100"
                            >
                              <Plus className="size-4" />
                            </Button>
                          ) : (
                            <div className="flex flex-col gap-1.5">
                              {shifts.map((shift) => {
                                const isBusy = busyShiftId === shift.id;
                                const isOverride = shift.locationOverride !== null;
                                const statusDotClass =
                                  shift.attendanceStatus === 'CLOCKED_OUT' ||
                                  shift.attendanceStatus === 'CLOCKED_IN'
                                    ? 'bg-emerald-500'
                                    : shift.attendanceStatus === 'MISSING_CLOCK_OUT'
                                      ? 'bg-destructive'
                                      : null;

                                return (
                                  <ContextMenu key={shift.id} disabled={isBusy}>
                                    <ContextMenuTrigger
                                      className={cn(
                                        'flex flex-col items-start p-1.5',
                                        isBusy && 'opacity-60'
                                      )}
                                    >
                                      <div className="flex items-center justify-between gap-1.5">
                                        <span className="truncate text-sm font-medium text-foreground">
                                          {shift.shiftName}
                                        </span>
                                        {statusDotClass && (
                                          <span
                                            className={cn(
                                              'size-2 shrink-0 rounded-full',
                                              statusDotClass
                                            )}
                                            title={shift.attendanceStatus
                                              .toLowerCase()
                                              .replace(/_/g, ' ')}
                                          />
                                        )}
                                      </div>

                                      <div className="mt-0.5 text-xs text-muted-foreground tabular-nums">
                                        {shift.shiftHour}
                                      </div>

                                      <div className="mt-1.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                                        {shift.effectiveAllowOffsite ? (
                                          <Home className="size-3 shrink-0" />
                                        ) : (
                                          <MapPin className="size-3 shrink-0" />
                                        )}
                                        <span className="truncate">
                                          {shift.effectiveAllowOffsite ? 'WFH' : 'Office'}
                                        </span>
                                        {isOverride && (
                                          <Badge
                                            variant="secondary"
                                            className="h-4.5 px-1.5 text-xs font-normal"
                                          >
                                            Override
                                          </Badge>
                                        )}
                                      </div>
                                    </ContextMenuTrigger>

                                    <ContextMenuContent className="w-56">
                                      <ContextMenuItem
                                        disabled={isBusy}
                                        onClick={() =>
                                          void handleUpdateLocation(shift, emp.name, 'REMOTE')
                                        }
                                        className="justify-between"
                                      >
                                        <span className="flex items-center gap-2">
                                          <Home className="size-4 text-muted-foreground" />
                                          <span>Allow WFH / offsite</span>
                                        </span>
                                        {shift.locationOverride === 'REMOTE' && (
                                          <Check className="size-4 text-emerald-600" />
                                        )}
                                      </ContextMenuItem>

                                      <ContextMenuItem
                                        disabled={isBusy}
                                        onClick={() =>
                                          void handleUpdateLocation(shift, emp.name, 'OFFICE')
                                        }
                                        className="justify-between"
                                      >
                                        <span className="flex items-center gap-2">
                                          <MapPin className="size-4 text-muted-foreground" />
                                          <span>Require office</span>
                                        </span>
                                        {shift.locationOverride === 'OFFICE' && (
                                          <Check className="size-4 text-emerald-600" />
                                        )}
                                      </ContextMenuItem>

                                      {shift.locationOverride !== null && (
                                        <ContextMenuItem
                                          disabled={isBusy}
                                          onClick={() =>
                                            void handleUpdateLocation(shift, emp.name, null)
                                          }
                                        >
                                          <RotateCcw className="size-4 text-muted-foreground" />
                                          <span>Use employee default</span>
                                        </ContextMenuItem>
                                      )}

                                      <ContextMenuSeparator />

                                      <ContextMenuItem
                                        disabled={isBusy}
                                        variant="destructive"
                                        onClick={() =>
                                          setPendingDelete({ shift, employeeName: emp.name })
                                        }
                                      >
                                        <Trash2 className="size-4" />
                                        <span>Remove shift</span>
                                      </ContextMenuItem>
                                    </ContextMenuContent>
                                  </ContextMenu>
                                );
                              })}
                            </div>
                          )}
                        </TableCell>
                      );
                    })}
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </div>

      {/* Quick Assign Dialog */}
      <Dialog
        open={quickAssignTarget !== null}
        onOpenChange={(open) => {
          if (!open && !qaPending) {
            setQuickAssignTarget(null);
            setQaError(null);
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Assign shift</DialogTitle>
            <DialogDescription>
              {quickAssignTarget
                ? `${quickAssignTarget.employee.name} • ${formatFullDate(quickAssignTarget.date)}`
                : ''}
            </DialogDescription>
          </DialogHeader>

          {qaError && (
            <Alert variant="destructive">
              <AlertCircle />
              <AlertTitle>Unable to assign shift</AlertTitle>
              <AlertDescription>{qaError}</AlertDescription>
            </Alert>
          )}

          {activeTemplates.length === 0 ? (
            <Alert>
              <AlertCircle />
              <AlertTitle>No shift templates available</AlertTitle>
              <AlertDescription>
                Create an active shift template first before assigning shifts.
              </AlertDescription>
            </Alert>
          ) : (
            <form
              id="quickAssignShiftForm"
              onSubmit={handleQuickAssignSubmit}
              className="space-y-4"
            >
              <div className="space-y-2">
                <Label htmlFor="qa-shiftId">Shift template</Label>
                <Select
                  items={templateSelectItems}
                  value={qaShiftId}
                  onValueChange={(val) => {
                    if (val) setQaShiftId(val);
                  }}
                >
                  <SelectTrigger id="qa-shiftId" className="h-9 w-full">
                    <SelectValue placeholder="Select a shift template" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      {activeTemplates.map((t) => (
                        <SelectItem key={t.id} value={String(t.id)}>
                          {t.name} ({t.hours})
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label htmlFor="qa-locationOverride">Location policy</Label>
                <Select
                  items={{
                    DEFAULT: 'Follow employee default',
                    OFFICE: 'Office required (geofence)',
                    REMOTE: 'WFH / Offsite allowed',
                  }}
                  value={qaLocationOverride}
                  onValueChange={(val) => {
                    if (val === 'DEFAULT' || val === 'OFFICE' || val === 'REMOTE') {
                      setQaLocationOverride(val);
                    }
                  }}
                >
                  <SelectTrigger id="qa-locationOverride" className="h-9 w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      <SelectItem value="DEFAULT">Follow employee default</SelectItem>
                      <SelectItem value="OFFICE">Office required (geofence)</SelectItem>
                      <SelectItem value="REMOTE">WFH / Offsite allowed</SelectItem>
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </div>

              <label
                htmlFor="qa-allowOvertime"
                className="flex items-start gap-2.5 pt-1 text-sm text-foreground cursor-pointer select-none"
              >
                <Checkbox
                  id="qa-allowOvertime"
                  checked={qaAllowOvertime}
                  onCheckedChange={(checked) => setQaAllowOvertime(checked === true)}
                  className="mt-0.5"
                />
                <span>Allow overtime (up to 180 mins)</span>
              </label>
            </form>
          )}

          <DialogFooter>
            <DialogClose render={<Button type="button" variant="outline" disabled={qaPending} />}>
              Cancel
            </DialogClose>
            {activeTemplates.length > 0 && (
              <Button type="submit" form="quickAssignShiftForm" disabled={qaPending}>
                {qaPending ? 'Assigning...' : 'Assign shift'}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Copy Previous Week Confirmation */}
      <ConfirmDialog
        open={confirmCopyPrev}
        onOpenChange={setConfirmCopyPrev}
        title="Copy previous week's schedule?"
        description={`Copies all active employees' shifts (including overtime and WFH overrides) from ${formatWeekRangeLabel(
          moment(days[0], 'YYYY-MM-DD', true).subtract(7, 'days').format('YYYY-MM-DD'),
          moment(days[6], 'YYYY-MM-DD', true).subtract(7, 'days').format('YYYY-MM-DD')
        )} into ${formatWeekRangeLabel(days[0], days[6])}. Existing shifts in this week will be kept.`}
        confirmLabel="Copy shifts"
        pending={copyingPrev}
        onConfirm={async () => {
          setConfirmCopyPrev(false);
          await handleCopyPreviousWeek();
        }}
      />

      {/* Delete Shift Confirmation */}
      <ConfirmDialog
        open={pendingDelete !== null}
        onOpenChange={(open) => {
          if (!open) setPendingDelete(null);
        }}
        title="Remove scheduled shift?"
        description={
          pendingDelete
            ? `This permanently deletes ${pendingDelete.employeeName}'s ${pendingDelete.shift.shiftName} assignment on ${formatFullDate(pendingDelete.shift.shiftDate)} and any linked attendance record.`
            : ''
        }
        confirmLabel="Remove shift"
        variant="destructive"
        pending={busyShiftId !== null}
        onConfirm={async () => {
          if (!pendingDelete) return;
          const target = pendingDelete;
          setPendingDelete(null);
          await handleDeleteShift(target.shift, target.employeeName);
        }}
      />
    </div>
  );
}
