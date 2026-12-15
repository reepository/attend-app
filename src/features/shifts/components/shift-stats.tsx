'use client';

import { useQuery } from '@tanstack/react-query';
import { CalendarClock, CalendarDays, Hourglass, Timer } from 'lucide-react';
import { fetchApiJson } from '@/lib/api-client';
import {
  Card,
  CardAction,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';

interface ShiftStatsResponse {
  todayStr: string;
  scheduledTodayCount: number;
  upcomingShiftsCount: number;
  activeTemplatesCount: number;
  overtimeEnabledCount: number;
}

export function ShiftStats() {
  const { data, isPending } = useQuery({
    queryKey: ['shift-stats'],
    queryFn: ({ signal }) =>
      fetchApiJson<ShiftStatsResponse>('/api/shifts/stats', undefined, signal),
  });

  const stats = [
    {
      label: 'Scheduled today',
      value: data?.scheduledTodayCount ?? 0,
      icon: CalendarDays,
    },
    {
      label: 'Upcoming shifts',
      value: data?.upcomingShiftsCount ?? 0,
      icon: CalendarClock,
    },
    {
      label: 'Active templates',
      value: data?.activeTemplatesCount ?? 0,
      icon: Hourglass,
    },
    {
      label: 'Overtime enabled',
      value: data?.overtimeEnabledCount ?? 0,
      icon: Timer,
    },
  ];

  return (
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
                <CardTitle className="text-3xl font-semibold tabular-nums">{stat.value}</CardTitle>
              )}
              <CardAction>
                <Icon className="size-4 text-muted-foreground" />
              </CardAction>
            </CardHeader>
          </Card>
        );
      })}
    </div>
  );
}

