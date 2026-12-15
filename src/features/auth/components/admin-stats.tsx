'use client';

import { useQuery } from '@tanstack/react-query';
import { Shield, ShieldAlert, ShieldCheck, Users } from 'lucide-react';
import { fetchApiJson } from '@/lib/api-client';
import {
  Card,
  CardAction,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';

interface AdminsStatsPayload {
  stats: {
    totalCount: number;
    activeCount: number;
    superAdminCount: number;
    disabledCount: number;
  };
}

export function AdminStats() {
  const { data, isPending } = useQuery({
    queryKey: ['admins-stats'],
    queryFn: ({ signal }) =>
      fetchApiJson<AdminsStatsPayload>('/api/admins', { page: 1, pageSize: 1 }, signal),
  });

  const stats = [
    {
      label: 'Total admins',
      value: data?.stats.totalCount ?? 0,
      icon: Users,
    },
    {
      label: 'Active accounts',
      value: data?.stats.activeCount ?? 0,
      icon: ShieldCheck,
    },
    {
      label: 'Super admins',
      value: data?.stats.superAdminCount ?? 0,
      icon: Shield,
    },
    {
      label: 'Disabled accounts',
      value: data?.stats.disabledCount ?? 0,
      icon: ShieldAlert,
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

