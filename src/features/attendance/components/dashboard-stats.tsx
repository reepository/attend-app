'use client';

import { useQuery } from '@tanstack/react-query';
import { CalendarClock, ClockAlert, UserCheck, Users } from 'lucide-react';
import { fetchApiJson } from '@/lib/api-client';
import {
  Card,
  CardAction,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';

interface DashboardStatsResponse {
  todayStr: string;
  activeEmployeeCount: number;
  scheduledTodayCount: number;
  clockedInCount: number;
  lateCount: number;
}

export function DashboardStats() {
  const { data, isPending } = useQuery({
    queryKey: ['dashboard-stats'],
    queryFn: ({ signal }) =>
      fetchApiJson<DashboardStatsResponse>('/api/attendance/dashboard-stats', undefined, signal),
  });

  const stats = [
    {
      label: 'Active employees',
      value: data?.activeEmployeeCount ?? 0,
      icon: Users,
    },
    {
      label: 'Scheduled today',
      value: data?.scheduledTodayCount ?? 0,
      icon: CalendarClock,
    },
    {
      label: 'Present / Clocked In',
      value: data?.clockedInCount ?? 0,
      icon: UserCheck,
    },
    {
      label: 'Late arrivals today',
      value: data?.lateCount ?? 0,
      icon: ClockAlert,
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

