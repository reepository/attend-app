'use client';

import { useMemo, useState, type FormEvent } from 'react';
import moment from 'moment';
import { useQueryClient } from '@tanstack/react-query';
import { assignEmployeeShiftsBulk } from '@/features/shifts/actions/shifts';
import { formatShortDate } from '@/lib/date';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { DatePicker } from '@/components/ui/date-picker';
import { Form, FormField, FormLabel } from '@/components/ui/form';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

const WEEKDAY_OPTIONS = [
  { value: 1, label: 'Mon' },
  { value: 2, label: 'Tue' },
  { value: 3, label: 'Wed' },
  { value: 4, label: 'Thu' },
  { value: 5, label: 'Fri' },
  { value: 6, label: 'Sat' },
  { value: 0, label: 'Sun' },
] as const;

const WORKDAYS = [1, 2, 3, 4, 5];
const ALL_DAYS = [1, 2, 3, 4, 5, 6, 0];

export function AssignShiftForm({
  activeShifts,
  activeEmployees,
  todayStr,
  businessTz,
}: {
  activeShifts: { id: number; name: string; startTime: string; endTime: string }[];
  activeEmployees: { id: number; name: string; employeeCode: string }[];
  todayStr: string;
  businessTz: string;
}) {
  const qc = useQueryClient();
  const [targetMode, setTargetMode] = useState<'SELECTED' | 'ALL'>('SELECTED');
  const [shiftId, setShiftId] = useState(activeShifts[0] ? String(activeShifts[0].id) : '');
  const [locationOverride, setLocationOverride] = useState<'DEFAULT' | 'OFFICE' | 'REMOTE'>('DEFAULT');
  const [startDate, setStartDate] = useState(todayStr);
  const [endDate, setEndDate] = useState(todayStr);
  const [selectedDays, setSelectedDays] = useState<number[]>(ALL_DAYS);
  const [pending, setPending] = useState(false);
  const [feedback, setFeedback] = useState<{ text: string; isError: boolean } | null>(null);

  const toggleDay = (day: number) => {
    setSelectedDays((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day]
    );
  };

  const applyRangePreset = (daysCount: number) => {
    const start = moment(startDate, 'YYYY-MM-DD', true);
    if (!start.isValid()) return;
    setEndDate(start.clone().add(daysCount - 1, 'days').format('YYYY-MM-DD'));
    if (daysCount >= 7 && selectedDays.length === 7) {
      setSelectedDays(WORKDAYS);
    }
  };

  const matchingDayCount = useMemo(() => {
    const start = moment(startDate, 'YYYY-MM-DD', true);
    const end = moment(endDate || startDate, 'YYYY-MM-DD', true);
    if (!start.isValid() || !end.isValid() || end.isBefore(start)) return 0;
    const allowed = new Set(selectedDays);
    let count = 0;
    const cursor = start.clone();
    while (cursor.isSameOrBefore(end) && count < 100) {
      if (allowed.has(cursor.day())) count += 1;
      cursor.add(1, 'day');
    }
    return count;
  }, [startDate, endDate, selectedDays]);

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setPending(true);
    setFeedback(null);

    const formData = new FormData(e.currentTarget);
    const { data, error } = await assignEmployeeShiftsBulk(formData);
    setPending(false);

    if (error || !data) {
      setFeedback({ text: error?.message ?? 'Failed to assign shifts.', isError: true });
      return;
    }

    const skippedText =
      data.skippedCount > 0 ? ` (${data.skippedCount} already assigned, skipped)` : '';
    setFeedback({
      text: `Assigned ${data.shiftName}: ${data.createdCount} shift(s) created across ${data.employeeCount} employee(s) and ${data.dayCount} day(s)${skippedText}.`,
      isError: false,
    });
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['weekly-schedule'] }),
      qc.invalidateQueries({ queryKey: ['assigned-shifts'] }),
      qc.invalidateQueries({ queryKey: ['shift-stats'] }),
      qc.invalidateQueries({ queryKey: ['today-roster'] }),
      qc.invalidateQueries({ queryKey: ['dashboard-stats'] }),
    ]);
  };

  return (
    <div className="w-full max-w-2xl mx-auto flex flex-col gap-5">
      {feedback && (
        <div
          className={
            feedback.isError
              ? 'rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/60 dark:text-red-300'
              : 'rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/60 dark:text-emerald-300'
          }
        >
          {feedback.text}
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Assign shift</CardTitle>
          <CardDescription>
            Schedule all or selected employees for a single date or a date range.
          </CardDescription>
        </CardHeader>

        <CardContent>
          <Form id="assignShiftForm" onSubmit={handleSubmit}>
            <FormField>
              <FormLabel>Employees</FormLabel>
              <div className="grid grid-cols-2 gap-2 pt-1">
                <label className="flex items-center gap-2 rounded-md border border-input bg-background px-3 py-2 text-sm font-medium text-foreground cursor-pointer">
                  <input
                    type="radio"
                    name="targetMode"
                    value="SELECTED"
                    checked={targetMode === 'SELECTED'}
                    onChange={() => setTargetMode('SELECTED')}
                  />
                  <span>Selected</span>
                </label>
                <label className="flex items-center gap-2 rounded-md border border-input bg-background px-3 py-2 text-sm font-medium text-foreground cursor-pointer">
                  <input
                    type="radio"
                    name="targetMode"
                    value="ALL"
                    checked={targetMode === 'ALL'}
                    onChange={() => setTargetMode('ALL')}
                  />
                  <span>All active ({activeEmployees.length})</span>
                </label>
              </div>

              {targetMode === 'SELECTED' && (
                <div className="mt-2 h-48 overflow-y-auto rounded-md border border-input bg-background p-2 space-y-1.5">
                  {activeEmployees.length === 0 ? (
                    <p className="text-sm text-muted-foreground px-1 py-2">No active employees.</p>
                  ) : (
                    activeEmployees.map((emp) => (
                      <label
                        key={emp.id}
                        className="flex items-center gap-2 rounded px-1.5 py-1 text-sm text-foreground hover:bg-muted cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          name="employeeIds"
                          value={emp.id}
                          className="size-3.5 rounded border-input"
                        />
                        <span className="truncate">
                          {emp.name}{' '}
                          <span className="text-muted-foreground">({emp.employeeCode})</span>
                        </span>
                      </label>
                    ))
                  )}
                </div>
              )}
            </FormField>

            <FormField>
              <FormLabel htmlFor="shiftId">Shift template</FormLabel>
              <input type="hidden" name="shiftId" value={shiftId} />
              <Select
                items={Object.fromEntries(
                  activeShifts.map((shift) => [
                    String(shift.id),
                    `${shift.name} (${shift.startTime.slice(0, 5)} – ${shift.endTime.slice(0, 5)})`,
                  ])
                )}
                value={shiftId}
                onValueChange={(val) => {
                  if (val) setShiftId(val);
                }}
              >
                <SelectTrigger id="shiftId" className="h-9 w-full">
                  <SelectValue placeholder="Select a shift template" />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {activeShifts.map((shift) => (
                      <SelectItem key={shift.id} value={String(shift.id)}>
                        {shift.name} ({shift.startTime.slice(0, 5)} – {shift.endTime.slice(0, 5)})
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </FormField>

            <div className="space-y-2">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <FormField>
                  <FormLabel htmlFor="startDate">From date ({businessTz})</FormLabel>
                  <DatePicker
                    id="startDate"
                    name="startDate"
                    value={startDate}
                    onChange={(next) => {
                      setStartDate(next);
                      if (endDate && next > endDate) {
                        setEndDate(next);
                      }
                    }}
                  />
                </FormField>

                <FormField>
                  <FormLabel htmlFor="endDate">To date</FormLabel>
                  <DatePicker
                    id="endDate"
                    name="endDate"
                    value={endDate}
                    onChange={setEndDate}
                  />
                </FormField>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs text-muted-foreground mr-1">Quick range:</span>
                {[
                  { label: '1 day', days: 1 },
                  { label: '1 week', days: 7 },
                  { label: '2 weeks', days: 14 },
                  { label: '4 weeks', days: 28 },
                ].map((preset) => (
                  <Button
                    key={preset.label}
                    type="button"
                    variant="outline"
                    size="xs"
                    onClick={() => applyRangePreset(preset.days)}
                  >
                    {preset.label}
                  </Button>
                ))}
              </div>
            </div>

            <FormField>
              <div className="flex items-center justify-between gap-2">
                <FormLabel>Repeat on days</FormLabel>
                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    onClick={() => setSelectedDays(WORKDAYS)}
                  >
                    Mon–Fri
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    onClick={() => setSelectedDays(ALL_DAYS)}
                  >
                    Every day
                  </Button>
                </div>
              </div>

              {selectedDays.map((day) => (
                <input key={day} type="hidden" name="daysOfWeek" value={day} />
              ))}

              <div className="grid grid-cols-7 gap-1.5 pt-1">
                {WEEKDAY_OPTIONS.map((d) => {
                  const active = selectedDays.includes(d.value);
                  return (
                    <Button
                      key={d.value}
                      type="button"
                      variant={active ? 'default' : 'outline'}
                      size="sm"
                      onClick={() => toggleDay(d.value)}
                      className="px-0"
                    >
                      {d.label}
                    </Button>
                  );
                })}
              </div>

              <p className="pt-1 text-xs text-muted-foreground tabular-nums">
                {matchingDayCount > 0
                  ? `${matchingDayCount} matching ${matchingDayCount === 1 ? 'day' : 'days'} between ${formatShortDate(startDate)} and ${formatShortDate(endDate || startDate)}.`
                  : 'Select at least one weekday matching your date range.'}
              </p>
            </FormField>

            <FormField>
              <FormLabel htmlFor="locationOverride">Location policy</FormLabel>
              <input type="hidden" name="locationOverride" value={locationOverride} />
              <Select
                items={{
                  DEFAULT: 'Follow employee default',
                  OFFICE: 'Office required (geofence)',
                  REMOTE: 'WFH / Offsite allowed',
                }}
                value={locationOverride}
                onValueChange={(val) => {
                  if (val === 'DEFAULT' || val === 'OFFICE' || val === 'REMOTE') {
                    setLocationOverride(val);
                  }
                }}
              >
                <SelectTrigger id="locationOverride" className="h-9 w-full">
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
            </FormField>

            <FormField>
              <label className="flex items-center gap-2.5 text-sm text-foreground cursor-pointer pt-1">
                <input
                  id="skipHolidays"
                  name="skipHolidays"
                  type="checkbox"
                  value="true"
                  defaultChecked
                  className="size-4 rounded border-input"
                />
                <span>Skip registered company holidays</span>
              </label>
            </FormField>

            <FormField>
              <label className="flex items-center gap-2.5 text-sm text-foreground cursor-pointer pt-1">
                <input
                  id="allowOvertime"
                  name="allowOvertime"
                  type="checkbox"
                  value="true"
                  className="size-4 rounded border-input"
                />
                <span>Allow overtime (up to 180 mins)</span>
              </label>
            </FormField>
          </Form>
        </CardContent>

        <CardFooter>
          <Button
            type="submit"
            form="assignShiftForm"
            disabled={pending || matchingDayCount === 0}
            className="w-full"
          >
            {pending ? 'Assigning...' : 'Assign shift(s)'}
          </Button>
        </CardFooter>
      </Card>
    </div>
  );
}
