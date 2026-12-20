'use client';

import { useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  CalendarOff,
  CheckCircle2,
  Plus,
  Trash2,
} from 'lucide-react';
import type { CompanyHolidayRow, HolidaysApiResponse } from '@/app/api/holidays/route';
import {
  createCompanyHoliday,
  deleteCompanyHoliday,
} from '@/features/settings/actions/holidays';
import { fetchApiJson } from '@/lib/api-client';
import { formatFullDate } from '@/lib/date';
import { Banner, BannerDescription, BannerTitle } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { DatePicker } from '@/components/ui/date-picker';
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

export function HolidaysCard() {
  const qc = useQueryClient();
  const [date, setDate] = useState('');
  const [name, setName] = useState('');
  const [adding, setAdding] = useState(false);
  const [busyDeleteId, setBusyDeleteId] = useState<number | null>(null);
  const [pendingDelete, setPendingDelete] = useState<CompanyHolidayRow | null>(null);
  const [banner, setBanner] = useState<{ text: string; isError?: boolean } | null>(null);

  const { data, isPending } = useQuery({
    queryKey: ['company-holidays'],
    queryFn: ({ signal }) => fetchApiJson<HolidaysApiResponse>('/api/holidays', undefined, signal),
  });

  const holidays = data?.holidays ?? [];

  const handleAddHoliday = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!date) {
      setBanner({ text: 'Please pick a holiday date.', isError: true });
      return;
    }

    setAdding(true);
    setBanner(null);

    const fd = new FormData();
    fd.set('date', date);
    fd.set('name', name);

    const { data: resData, error } = await createCompanyHoliday(fd);
    setAdding(false);

    if (error || !resData) {
      setBanner({ text: error?.message ?? 'Failed to add holiday.', isError: true });
      return;
    }

    setDate('');
    setName('');
    setBanner({
      text: `Added "${resData.holiday.name}" on ${formatFullDate(resData.holiday.date)}.`,
    });
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['company-holidays'] }),
      qc.invalidateQueries({ queryKey: ['weekly-schedule'] }),
      qc.invalidateQueries({ queryKey: ['monthly-payroll'] }),
      qc.invalidateQueries({ queryKey: ['attendance-trends'] }),
    ]);
  };

  const handleDelete = async (holiday: CompanyHolidayRow) => {
    setBusyDeleteId(holiday.id);
    setBanner(null);
    const { error } = await deleteCompanyHoliday(holiday.id);
    setBusyDeleteId(null);

    if (error) {
      setBanner({ text: error.message, isError: true });
      return;
    }

    setBanner({ text: `Removed "${holiday.name}" (${formatFullDate(holiday.date)}).` });
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['company-holidays'] }),
      qc.invalidateQueries({ queryKey: ['weekly-schedule'] }),
      qc.invalidateQueries({ queryKey: ['monthly-payroll'] }),
      qc.invalidateQueries({ queryKey: ['attendance-trends'] }),
    ]);
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Company holidays</CardTitle>
        <CardDescription>
          Public or company-wide non-working days. Recurring shift assignments can skip these dates
          automatically, and payroll will not count them as unexcused absences.
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-4">
        {banner && (
          <Banner
            variant={banner.isError ? 'destructive' : 'default'}
            onClose={() => setBanner(null)}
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

        <form
          onSubmit={handleAddHoliday}
          className="grid grid-cols-1 gap-3 sm:grid-cols-[180px_1fr_auto] sm:items-end"
        >
          <div className="space-y-1.5">
            <Label htmlFor="holiday-date">Date</Label>
            <DatePicker
              id="holiday-date"
              value={date}
              onChange={setDate}
              placeholder="Pick date"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="holiday-name">Holiday name</Label>
            <Input
              id="holiday-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Christmas Day"
              required
              minLength={2}
              maxLength={100}
            />
          </div>

          <Button type="submit" disabled={adding} className="h-9">
            <Plus className="size-4" />
            <span>{adding ? 'Adding...' : 'Add holiday'}</span>
          </Button>
        </form>

        {isPending ? (
          <div className="space-y-2">
            <Skeleton className="h-12 w-full rounded-lg" />
            <Skeleton className="h-12 w-full rounded-lg" />
          </div>
        ) : holidays.length === 0 ? (
          <Empty className="border-0 py-6">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <CalendarOff />
              </EmptyMedia>
              <EmptyTitle>No company holidays configured</EmptyTitle>
              <EmptyDescription>
                Add upcoming public holidays above so schedules and payroll handle them
                automatically.
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <div className="divide-y divide-border rounded-lg border border-border">
            {holidays.map((h) => (
              <div
                key={h.id}
                className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-sm"
              >
                <div className="min-w-0">
                  <div className="font-medium text-foreground">{h.name}</div>
                  <div className="text-xs text-muted-foreground">{formatFullDate(h.date)}</div>
                </div>

                <Button
                  type="button"
                  variant="outline"
                  size="icon-sm"
                  aria-label={`Remove ${h.name}`}
                  disabled={busyDeleteId === h.id}
                  onClick={() => setPendingDelete(h)}
                >
                  <Trash2 className="size-4" />
                </Button>
              </div>
            ))}
          </div>
        )}
      </CardContent>

      <ConfirmDialog
        open={pendingDelete !== null}
        onOpenChange={(open) => {
          if (!open) setPendingDelete(null);
        }}
        title="Remove company holiday?"
        description={
          pendingDelete
            ? `Remove "${pendingDelete.name}" on ${formatFullDate(pendingDelete.date)} from the company holiday calendar?`
            : ''
        }
        confirmLabel="Remove holiday"
        variant="destructive"
        pending={busyDeleteId !== null}
        onConfirm={async () => {
          if (!pendingDelete) return;
          const target = pendingDelete;
          setPendingDelete(null);
          await handleDelete(target);
        }}
      />
    </Card>
  );
}

