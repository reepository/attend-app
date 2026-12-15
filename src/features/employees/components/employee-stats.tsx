'use client';

import { useQuery } from '@tanstack/react-query';
import { MapPin, ScanFace, UserCheck, Users } from 'lucide-react';
import { fetchApiJson } from '@/lib/api-client';
import {
  Card,
  CardAction,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';

interface EmployeeStatsResponse {
  totalEmployeesCount: number;
  activeEmployeesCount: number;
  faceEnrolledCount: number;
  offsiteAllowedCount: number;
}

export function EmployeeStats() {
  const { data, isPending } = useQuery({
    queryKey: ['employee-stats'],
    queryFn: ({ signal }) =>
      fetchApiJson<EmployeeStatsResponse>('/api/employees/stats', undefined, signal),
  });

  const stats = [
    {
      label: 'Total employees',
      value: data?.totalEmployeesCount ?? 0,
      icon: Users,
    },
    {
      label: 'Active employees',
      value: data?.activeEmployeesCount ?? 0,
      icon: UserCheck,
    },
    {
      label: 'Face enrolled',
      value: data?.faceEnrolledCount ?? 0,
      icon: ScanFace,
    },
    {
      label: 'Offsite allowed',
      value: data?.offsiteAllowedCount ?? 0,
      icon: MapPin,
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

