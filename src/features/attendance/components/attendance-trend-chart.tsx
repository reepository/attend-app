'use client';

import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from 'recharts';
import { AlertCircle, BarChart3 } from 'lucide-react';
import type { AttendanceTrendsResponse } from '@/app/api/attendance/trends/route';
import { fetchApiJson } from '@/lib/api-client';
import { formatFullDate } from '@/lib/date';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from '@/components/ui/chart';
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';

const RANGE_OPTIONS: Record<string, string> = {
  '7': 'Last 7 days',
  '14': 'Last 14 days',
  '30': 'Last 30 days',
};

const chartConfig = {
  onTime: {
    label: 'On time',
    theme: {
      light: 'hsl(152 60% 42%)',
      dark: 'hsl(152 55% 48%)',
    },
  },
  late: {
    label: 'Late',
    theme: {
      light: 'hsl(38 92% 50%)',
      dark: 'hsl(38 90% 55%)',
    },
  },
  excused: {
    label: 'Excused',
    theme: {
      light: 'hsl(215 16% 62%)',
      dark: 'hsl(215 16% 52%)',
    },
  },
  absent: {
    label: 'Absent',
    theme: {
      light: 'hsl(0 72% 51%)',
      dark: 'hsl(0 72% 56%)',
    },
  },
} satisfies ChartConfig;

export function AttendanceTrendChart() {
  const [days, setDays] = useState<'7' | '14' | '30'>('14');

  const { data, isPending, isError, error } = useQuery({
    queryKey: ['attendance-trends', days],
    queryFn: ({ signal }) =>
      fetchApiJson<AttendanceTrendsResponse>('/api/attendance/trends', { days }, signal),
    placeholderData: keepPreviousData,
  });

  const points = data?.points ?? [];
  const hasAnyShifts = (data?.summary.totalScheduled ?? 0) > 0;

  return (
    <Card>
      <CardHeader>
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle>Attendance trend</CardTitle>
            {data && hasAnyShifts && (
              <Badge variant="secondary" className="tabular-nums">
                {data.summary.attendanceRatePct}% present
              </Badge>
            )}
          </div>
          <CardDescription>
            Daily breakdown of on-time, late, excused, and absent shifts over the last {days} days.
          </CardDescription>
        </div>

        <CardAction>
          <Select
            items={RANGE_OPTIONS}
            value={days}
            onValueChange={(val) => {
              if (val === '7' || val === '14' || val === '30') setDays(val);
            }}
          >
            <SelectTrigger className="h-9 w-36" aria-label="Select trend period">
              <SelectValue />
            </SelectTrigger>
            <SelectContent align="end">
              <SelectGroup>
                {Object.entries(RANGE_OPTIONS).map(([val, label]) => (
                  <SelectItem key={val} value={val}>
                    {label}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </CardAction>
      </CardHeader>

      <CardContent>
        {isError ? (
          <Alert variant="destructive">
            <AlertCircle className="size-4" />
            <AlertTitle>Unable to load attendance trends</AlertTitle>
            <AlertDescription>
              {error instanceof Error ? error.message : 'Failed to load chart data.'}
            </AlertDescription>
          </Alert>
        ) : isPending ? (
          <Skeleton className="h-64 w-full rounded-lg" />
        ) : !hasAnyShifts ? (
          <Empty className="border-0 py-8">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <BarChart3 />
              </EmptyMedia>
              <EmptyTitle>No attendance data in this period</EmptyTitle>
              <EmptyDescription>
                Assign shifts and record attendance to see daily trends here.
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <ChartContainer config={chartConfig} className="h-64 w-full">
            <BarChart data={points} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
              <CartesianGrid vertical={false} strokeDasharray="3 3" />
              <XAxis
                dataKey="label"
                tickLine={false}
                axisLine={false}
                tickMargin={8}
                minTickGap={16}
              />
              <YAxis
                allowDecimals={false}
                tickLine={false}
                axisLine={false}
                tickMargin={8}
              />
              <ChartTooltip
                content={
                  <ChartTooltipContent
                    labelFormatter={(_, payload) => {
                      const item = payload?.[0]?.payload as { date?: string } | undefined;
                      return item?.date ? formatFullDate(item.date) : '';
                    }}
                  />
                }
              />
              <ChartLegend content={<ChartLegendContent />} />
              <Bar dataKey="onTime" stackId="a" fill="var(--color-onTime)" radius={[0, 0, 0, 0]} />
              <Bar dataKey="late" stackId="a" fill="var(--color-late)" radius={[0, 0, 0, 0]} />
              <Bar dataKey="excused" stackId="a" fill="var(--color-excused)" radius={[0, 0, 0, 0]} />
              <Bar dataKey="absent" stackId="a" fill="var(--color-absent)" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ChartContainer>
        )}
      </CardContent>
    </Card>
  );
}

