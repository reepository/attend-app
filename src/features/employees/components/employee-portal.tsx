'use client';

import { useState, type FormEvent, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  CalendarDays,
  CheckCircle2,
  Clock,
  FilePlus2,
  Home,
  MapPin,
  ScanFace,
  Send,
  Trash2,
} from 'lucide-react';
import type { EmployeePortalApiResponse } from '@/app/api/portal/route';
import {
  cancelEmployeeRequest,
  submitEmployeeRequest,
} from '@/features/employees/actions/requests';
import { fetchApiJson } from '@/lib/api-client';
import { formatFullDate, formatShortDate } from '@/lib/date';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Banner, BannerDescription, BannerTitle } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';

const REQUEST_TYPE_OPTIONS: Record<'WFH' | 'LEAVE' | 'SICK', string> = {
  WFH: 'Work From Home (WFH)',
  LEAVE: 'Annual / Personal Leave',
  SICK: 'Sick Leave',
};

const REQUEST_TYPE_BADGE: Record<'WFH' | 'LEAVE' | 'SICK', string> = {
  WFH: 'WFH',
  LEAVE: 'Leave',
  SICK: 'Sick',
};

export function EmployeePortal({
  token,
  todayStr,
  scannerSlot,
}: {
  token: string;
  todayStr: string;
  scannerSlot: ReactNode;
}) {
  const qc = useQueryClient();
  const [activeTab, setActiveTab] = useState<'checkin' | 'schedule' | 'requests'>('checkin');

  const [reqType, setReqType] = useState<'WFH' | 'LEAVE' | 'SICK'>('WFH');
  const [startDate, setStartDate] = useState(todayStr);
  const [endDate, setEndDate] = useState(todayStr);
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [banner, setBanner] = useState<{ text: string; isError?: boolean } | null>(null);
  const [pendingCancelId, setPendingCancelId] = useState<number | null>(null);
  const [canceling, setCanceling] = useState(false);

  const { data, isPending, isError, error } = useQuery({
    queryKey: ['employee-portal', token],
    queryFn: ({ signal }) =>
      fetchApiJson<EmployeePortalApiResponse>('/api/portal', { token }, signal),
    enabled: activeTab !== 'checkin',
  });

  const handleSubmitRequest = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setSubmitting(true);
    setBanner(null);

    const fd = new FormData();
    fd.set('token', token);
    fd.set('type', reqType);
    fd.set('startDate', startDate);
    fd.set('endDate', endDate || startDate);
    fd.set('reason', reason);

    const { error: actionError } = await submitEmployeeRequest(fd);
    setSubmitting(false);

    if (actionError) {
      setBanner({ text: actionError.message, isError: true });
      return;
    }

    setReason('');
    setBanner({ text: 'Request submitted and sent to your administrator for review.' });
    await qc.invalidateQueries({ queryKey: ['employee-portal', token] });
  };

  const handleCancelRequest = async (requestId: number) => {
    setCanceling(true);
    setBanner(null);
    const { error: actionError } = await cancelEmployeeRequest(token, requestId);
    setCanceling(false);

    if (actionError) {
      setBanner({ text: actionError.message, isError: true });
      return;
    }

    setBanner({ text: 'Pending request canceled.' });
    await qc.invalidateQueries({ queryKey: ['employee-portal', token] });
  };

  return (
    <div className="mx-auto w-full max-w-2xl space-y-4">
      <Tabs
        value={activeTab}
        onValueChange={(v) => {
          if (v === 'checkin' || v === 'schedule' || v === 'requests') setActiveTab(v);
        }}
      >
        <TabsList className="grid w-full grid-cols-3">
          <TabsTrigger value="checkin">
            <ScanFace className="size-4" />
            <span>Check-In</span>
          </TabsTrigger>
          <TabsTrigger value="schedule">
            <CalendarDays className="size-4" />
            <span>Schedule</span>
          </TabsTrigger>
          <TabsTrigger value="requests">
            <FilePlus2 className="size-4" />
            <span>Requests</span>
          </TabsTrigger>
        </TabsList>

        <TabsContent value="checkin" className="mt-4">
          {scannerSlot}
        </TabsContent>

        <TabsContent value="schedule" className="mt-4 space-y-4">
          {isError && (
            <Alert variant="destructive">
              <AlertCircle className="size-4" />
              <AlertTitle>Unable to load schedule</AlertTitle>
              <AlertDescription>
                {error instanceof Error ? error.message : 'Failed to load your schedule.'}
              </AlertDescription>
            </Alert>
          )}

          <Card>
            <CardHeader className="border-b">
              <CardTitle>Upcoming shifts</CardTitle>
              <CardDescription>Your scheduled shifts for the next 14 days.</CardDescription>
            </CardHeader>
            <CardContent className="pt-4">
              {isPending ? (
                <div className="space-y-3">
                  {Array.from({ length: 3 }).map((_, i) => (
                    <Skeleton key={i} className="h-14 w-full rounded-lg" />
                  ))}
                </div>
              ) : !data || data.upcomingShifts.length === 0 ? (
                <Empty className="border-0 py-6">
                  <EmptyHeader>
                    <EmptyMedia variant="icon">
                      <CalendarDays />
                    </EmptyMedia>
                    <EmptyTitle>No upcoming shifts</EmptyTitle>
                    <EmptyDescription>
                      You don&apos;t have any shifts scheduled in the next 14 days.
                    </EmptyDescription>
                  </EmptyHeader>
                </Empty>
              ) : (
                <div className="divide-y divide-border rounded-lg border border-border">
                  {data.upcomingShifts.map((shift) => (
                    <div
                      key={shift.id}
                      className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="font-medium text-foreground">
                          {formatFullDate(shift.shiftDate)}
                        </div>
                        <div className="text-xs text-muted-foreground tabular-nums">
                          {shift.shiftName} · {shift.shiftHour}
                          {shift.crossesMidnight ? ' (+1d)' : ''}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <Badge
                          variant={shift.effectiveAllowOffsite ? 'secondary' : 'outline'}
                          className="gap-1"
                        >
                          {shift.effectiveAllowOffsite ? (
                            <Home className="size-3" />
                          ) : (
                            <MapPin className="size-3" />
                          )}
                          <span>
                            {shift.effectiveAllowOffsite ? 'WFH' : 'Office'}
                            {shift.locationOverride ? ' · Override' : ''}
                          </span>
                        </Badge>
                        {shift.attendanceStatus !== 'NOT_STARTED' && (
                          <Badge variant="outline" className="capitalize">
                            {shift.attendanceStatus.toLowerCase().replace(/_/g, ' ')}
                          </Badge>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="border-b">
              <CardTitle>Recent attendance</CardTitle>
              <CardDescription>Your recorded attendance over the last 14 days.</CardDescription>
            </CardHeader>
            <CardContent className="pt-4">
              {isPending ? (
                <div className="space-y-3">
                  {Array.from({ length: 3 }).map((_, i) => (
                    <Skeleton key={i} className="h-12 w-full rounded-lg" />
                  ))}
                </div>
              ) : !data || data.recentHistory.length === 0 ? (
                <Empty className="border-0 py-6">
                  <EmptyHeader>
                    <EmptyMedia variant="icon">
                      <Clock />
                    </EmptyMedia>
                    <EmptyTitle>No attendance records yet</EmptyTitle>
                    <EmptyDescription>
                      Your clock-in and clock-out history will appear here.
                    </EmptyDescription>
                  </EmptyHeader>
                </Empty>
              ) : (
                <div className="divide-y divide-border rounded-lg border border-border">
                  {data.recentHistory.map((row) => (
                    <div
                      key={row.id}
                      className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="font-medium text-foreground">
                          {formatShortDate(row.shiftDate)} · {row.shiftName}
                        </div>
                        <div className="text-xs text-muted-foreground tabular-nums">
                          In {row.clockInFormatted} · Out {row.clockOutFormatted}
                          {row.lateMinutes > 0 ? ` · Late ${row.lateMinutes}m` : ''}
                          {row.rawOvertimeMinutes > 0 ? ` · OT ${row.rawOvertimeMinutes}m` : ''}
                        </div>
                      </div>
                      <Badge
                        variant={
                          row.status === 'CLOCKED_OUT'
                            ? 'default'
                            : row.status === 'MISSING_CLOCK_OUT'
                              ? 'destructive'
                              : 'secondary'
                        }
                        className="capitalize"
                      >
                        {row.status.toLowerCase().replace(/_/g, ' ')}
                      </Badge>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="requests" className="mt-4 space-y-4">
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
              <BannerTitle>{banner.isError ? 'Unable to submit' : 'Success'}</BannerTitle>
              <BannerDescription>{banner.text}</BannerDescription>
            </Banner>
          )}

          <Card>
            <CardHeader className="border-b">
              <CardTitle>Submit WFH or leave request</CardTitle>
              <CardDescription>
                Approved WFH requests automatically enable remote check-in; approved leave marks
                shifts as excused.
              </CardDescription>
            </CardHeader>

            <CardContent className="pt-4">
              <form id="employeeRequestForm" onSubmit={handleSubmitRequest} className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="req-type">Request type</Label>
                  <Select
                    items={REQUEST_TYPE_OPTIONS}
                    value={reqType}
                    onValueChange={(v) => {
                      if (v === 'WFH' || v === 'LEAVE' || v === 'SICK') setReqType(v);
                    }}
                  >
                    <SelectTrigger id="req-type" className="h-9 w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        {Object.entries(REQUEST_TYPE_OPTIONS).map(([val, label]) => (
                          <SelectItem key={val} value={val}>
                            {label}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor="req-start">From date</Label>
                    <DatePicker
                      id="req-start"
                      value={startDate}
                      onChange={(next) => {
                        setStartDate(next);
                        if (endDate && next > endDate) setEndDate(next);
                      }}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="req-end">To date</Label>
                    <DatePicker id="req-end" value={endDate} onChange={setEndDate} />
                  </div>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="req-reason">Reason</Label>
                  <Textarea
                    id="req-reason"
                    rows={3}
                    required
                    minLength={3}
                    maxLength={500}
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder="e.g. Working from home while awaiting home fiber technician"
                  />
                </div>
              </form>
            </CardContent>

            <CardFooter className="justify-end">
              <Button type="submit" form="employeeRequestForm" disabled={submitting}>
                <Send className="size-4" />
                <span>{submitting ? 'Submitting...' : 'Submit request'}</span>
              </Button>
            </CardFooter>
          </Card>

          <Card>
            <CardHeader className="border-b">
              <CardTitle>My requests</CardTitle>
              <CardDescription>Track approval status and administrator notes.</CardDescription>
            </CardHeader>
            <CardContent className="pt-4">
              {isPending ? (
                <div className="space-y-3">
                  {Array.from({ length: 2 }).map((_, i) => (
                    <Skeleton key={i} className="h-16 w-full rounded-lg" />
                  ))}
                </div>
              ) : !data || data.requests.length === 0 ? (
                <Empty className="border-0 py-6">
                  <EmptyHeader>
                    <EmptyMedia variant="icon">
                      <FilePlus2 />
                    </EmptyMedia>
                    <EmptyTitle>No requests yet</EmptyTitle>
                    <EmptyDescription>
                      Your submitted WFH, leave, and sick requests will appear here.
                    </EmptyDescription>
                  </EmptyHeader>
                </Empty>
              ) : (
                <div className="divide-y divide-border rounded-lg border border-border">
                  {data.requests.map((r) => (
                    <div key={r.id} className="flex items-start justify-between gap-3 p-3 text-sm">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge variant="outline">{REQUEST_TYPE_BADGE[r.type]}</Badge>
                          <span className="font-medium text-foreground tabular-nums">
                            {r.startDate === r.endDate
                              ? formatShortDate(r.startDate)
                              : `${formatShortDate(r.startDate)} – ${formatShortDate(r.endDate)}`}
                          </span>
                          <Badge
                            variant={
                              r.status === 'APPROVED'
                                ? 'default'
                                : r.status === 'REJECTED'
                                  ? 'destructive'
                                  : 'secondary'
                            }
                            className="capitalize"
                          >
                            {r.status.toLowerCase()}
                          </Badge>
                        </div>
                        <p className="text-xs text-muted-foreground">{r.reason}</p>
                        {r.reviewNote && (
                          <p className="text-xs text-foreground">Admin note: {r.reviewNote}</p>
                        )}
                      </div>

                      {r.status === 'PENDING' && (
                        <Button
                          type="button"
                          variant="outline"
                          size="icon-sm"
                          aria-label="Cancel request"
                          disabled={canceling}
                          onClick={() => setPendingCancelId(r.id)}
                        >
                          <Trash2 className="size-4" />
                        </Button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      <ConfirmDialog
        open={pendingCancelId !== null}
        onOpenChange={(open) => {
          if (!open) setPendingCancelId(null);
        }}
        title="Cancel pending request?"
        description="This removes your pending request before an administrator reviews it."
        confirmLabel="Cancel request"
        variant="destructive"
        pending={canceling}
        onConfirm={async () => {
          if (pendingCancelId === null) return;
          const id = pendingCancelId;
          setPendingCancelId(null);
          await handleCancelRequest(id);
        }}
      />
    </div>
  );
}

