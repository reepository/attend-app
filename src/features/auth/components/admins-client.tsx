'use client';

import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  CheckCircle2,
  RefreshCw,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { revokeAdminSession } from '@/features/auth/actions/auth';
import { fetchApiJson } from '@/lib/api-client';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import { Skeleton } from '@/components/ui/skeleton';
import { CreateAdminDialog } from './create-admin-dialog';

export interface AdminAccountRow {
  id: number;
  name: string;
  email: string;
  role: string;
  isActive: boolean;
  sessionVersion: number;
}

interface AdminsResponse {
  currentAdminId: number;
  admins: AdminAccountRow[];
  stats: {
    totalCount: number;
    activeCount: number;
    superAdminCount: number;
    disabledCount: number;
  };
}

export function AdminsClient() {
  const qc = useQueryClient();
  const [banner, setBanner] = useState<{ text: string; isError: boolean } | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);

  const { data, isPending, isFetching, isError, error, refetch } = useQuery({
    queryKey: ['admins-directory'],
    queryFn: ({ signal }) => fetchApiJson<AdminsResponse>('/api/admins', undefined, signal),
  });

  const admins = data?.admins ?? [];
  const currentAdminId = data?.currentAdminId ?? -1;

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

  const handleRevoke = async (admin: AdminAccountRow, isActive?: boolean) => {
    setBusyId(admin.id);
    setBanner(null);

    const fd = new FormData();
    fd.set('targetAdminId', String(admin.id));
    if (isActive !== undefined) {
      fd.set('isActive', String(isActive));
    }

    const { error: actionError } = await revokeAdminSession(fd);
    setBusyId(null);

    if (actionError) {
      setBanner({ text: actionError.message, isError: true });
      return;
    }

    setBanner({
      text:
        isActive === undefined
          ? `Revoked all active sessions for ${admin.name}.`
          : isActive
            ? `Enabled admin account for ${admin.name}.`
            : `Disabled admin account for ${admin.name}.`,
      isError: false,
    });
    await qc.invalidateQueries({ queryKey: ['admins-directory'] });
  };

  return (
    <div className="flex flex-col gap-5 p-5">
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
                  <CardTitle className="text-3xl font-semibold tabular-nums">
                    {stat.value}
                  </CardTitle>
                )}
                <CardAction>
                  <Icon className="size-4 text-muted-foreground" />
                </CardAction>
              </CardHeader>
            </Card>
          );
        })}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Administrator accounts</CardTitle>
          <CardDescription>
            Revoking sessions increments the account&apos;s session version and immediately logs out
            all active devices.
          </CardDescription>
          <CardAction className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="icon-sm"
              aria-label="Refresh admins"
              disabled={isFetching}
              onClick={() => void refetch()}
            >
              <RefreshCw className={`size-4 ${isFetching ? 'animate-spin' : ''}`} />
            </Button>
            <CreateAdminDialog />
          </CardAction>
        </CardHeader>

        <CardContent className="space-y-4">
          {banner && (
            <Alert variant={banner.isError ? 'destructive' : 'default'}>
              {banner.isError ? <AlertCircle /> : <CheckCircle2 />}
              <AlertTitle>{banner.isError ? 'Action failed' : 'Updated'}</AlertTitle>
              <AlertDescription>{banner.text}</AlertDescription>
            </Alert>
          )}

          {isError && (
            <Alert variant="destructive">
              <AlertCircle />
              <AlertTitle>Unable to load administrators</AlertTitle>
              <AlertDescription>
                {error instanceof Error ? error.message : 'Failed to load administrators.'}
              </AlertDescription>
            </Alert>
          )}

          <div className="overflow-x-auto rounded-lg border border-border">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-border bg-muted/40 text-xs text-muted-foreground font-normal">
                <tr>
                  <th className="py-3 px-4">Admin</th>
                  <th className="py-3 px-4">Role</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Session Ver.</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>

              <tbody className="divide-y divide-border">
                {isPending ? (
                  Array.from({ length: 4 }).map((_, i) => (
                    <tr key={`skeleton-${i}`}>
                      <td className="py-3.5 px-4">
                        <Skeleton className="h-4 w-40" />
                      </td>
                      <td className="py-3.5 px-4">
                        <Skeleton className="h-5 w-20" />
                      </td>
                      <td className="py-3.5 px-4">
                        <Skeleton className="h-5 w-16" />
                      </td>
                      <td className="py-3.5 px-4">
                        <Skeleton className="h-4 w-10" />
                      </td>
                      <td className="py-3.5 px-4">
                        <Skeleton className="ml-auto h-7 w-32" />
                      </td>
                    </tr>
                  ))
                ) : admins.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="p-0">
                      <Empty>
                        <EmptyHeader>
                          <EmptyMedia variant="icon">
                            <Shield />
                          </EmptyMedia>
                          <EmptyTitle>No administrator accounts</EmptyTitle>
                          <EmptyDescription>
                            Click &quot;Add admin&quot; above to create an administrator account.
                          </EmptyDescription>
                        </EmptyHeader>
                      </Empty>
                    </td>
                  </tr>
                ) : (
                  admins.map((admin) => {
                    const isSelf = admin.id === currentAdminId;

                    return (
                      <tr key={admin.id} className="hover:bg-muted/30">
                        <td className="py-3.5 px-4">
                          <div className="flex items-center gap-2 font-medium text-foreground">
                            <span>{admin.name}</span>
                            {isSelf && <Badge variant="secondary">You</Badge>}
                          </div>
                          <div className="text-xs text-muted-foreground">{admin.email}</div>
                        </td>

                        <td className="py-3.5 px-4">
                          <Badge variant={admin.role === 'SUPER_ADMIN' ? 'default' : 'outline'}>
                            {admin.role}
                          </Badge>
                        </td>

                        <td className="py-3.5 px-4">
                          {admin.isActive ? (
                            <Badge variant="default">Active</Badge>
                          ) : (
                            <Badge variant="destructive">Disabled</Badge>
                          )}
                        </td>

                        <td className="py-3.5 px-4 text-muted-foreground tabular-nums">
                          v{admin.sessionVersion}
                        </td>

                        <td className="py-3.5 px-4 text-right">
                          <div className="inline-flex items-center gap-2">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={busyId === admin.id}
                              onClick={() => handleRevoke(admin)}
                            >
                              Revoke Sessions
                            </Button>

                            {!isSelf && (
                              <Button
                                type="button"
                                variant={admin.isActive ? 'destructive' : 'secondary'}
                                size="sm"
                                disabled={busyId === admin.id}
                                onClick={() => handleRevoke(admin, !admin.isActive)}
                              >
                                {admin.isActive ? 'Disable' : 'Enable'}
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
