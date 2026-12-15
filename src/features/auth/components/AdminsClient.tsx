'use client';

import { useRef, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { createAdmin, revokeAdminSession } from '@/features/auth/actions/auth';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Form, FormField, FormInput, FormLabel } from '@/components/ui/form';

export interface AdminAccountRow {
  id: number;
  name: string;
  email: string;
  role: string;
  isActive: boolean;
  sessionVersion: number;
}

export function AdminsClient({
  admins,
  currentAdminId,
}: {
  admins: AdminAccountRow[];
  currentAdminId: number;
}) {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement | null>(null);
  const [revokeError, setRevokeError] = useState('');
  const [createFeedback, setCreateFeedback] = useState<{ text: string; isError: boolean } | null>(
    null
  );
  const [busyId, setBusyId] = useState<number | null>(null);
  const [creating, setCreating] = useState(false);

  const handleRevoke = async (targetAdminId: number, isActive?: boolean) => {
    setBusyId(targetAdminId);
    setRevokeError('');
    const fd = new FormData();
    fd.set('targetAdminId', String(targetAdminId));
    if (isActive !== undefined) {
      fd.set('isActive', String(isActive));
    }

    const { error } = await revokeAdminSession(fd);
    setBusyId(null);
    if (error) {
      setRevokeError(error.message);
      return;
    }
    router.refresh();
  };

  const handleCreate = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setCreating(true);
    setCreateFeedback(null);

    const fd = new FormData(e.currentTarget);
    const { data, error } = await createAdmin(fd);
    setCreating(false);

    if (error || !data) {
      setCreateFeedback({ text: error?.message ?? 'Failed to create admin.', isError: true });
      return;
    }

    setCreateFeedback({
      text: `Admin account created for ${data.admin.email}.`,
      isError: false,
    });
    formRef.current?.reset();
    router.refresh();
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-3 gap-3 items-start p-5">
      <Card className="xl:col-span-2">
        <CardHeader>
          <CardTitle>Administrator Accounts ({admins.length})</CardTitle>
          <CardDescription>
            Revoking sessions increments the account&apos;s session version and immediately logs out
            all active devices.
          </CardDescription>
        </CardHeader>

        {revokeError && (
          <div className="mx-6 mb-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-600">
            {revokeError}
          </div>
        )}

        <CardContent>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-border text-xs text-muted-foreground font-normal">
                <tr>
                  <th className="py-3 pr-4">Admin</th>
                  <th className="py-3 px-4">Role</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Session Ver.</th>
                  <th className="py-3 pl-4 text-right">Actions</th>
                </tr>
              </thead>

              <tbody className="divide-y divide-border">
                {admins.map((admin) => {
                  const isSelf = admin.id === currentAdminId;

                  return (
                    <tr key={admin.id}>
                      <td className="py-3.5 pr-4">
                        <div className="font-medium text-foreground">
                          {admin.name}
                          {isSelf && (
                            <span className="ml-1.5 rounded bg-indigo-50 px-1.5 py-0.5 text-xs font-medium text-indigo-700">
                              You
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-muted-foreground">{admin.email}</div>
                      </td>

                      <td className="py-3.5 px-4">
                        <span className="rounded-md bg-muted px-2 py-1 text-xs font-medium text-foreground">
                          {admin.role}
                        </span>
                      </td>

                      <td className="py-3.5 px-4">
                        {admin.isActive ? (
                          <span className="inline-flex items-center rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700">
                            Active
                          </span>
                        ) : (
                          <span className="inline-flex items-center rounded-full bg-red-50 px-2.5 py-0.5 text-xs font-medium text-red-700">
                            Disabled
                          </span>
                        )}
                      </td>

                      <td className="py-3.5 px-4 text-muted-foreground">v{admin.sessionVersion}</td>

                      <td className="py-3.5 pl-4 text-right">
                        <div className="inline-flex items-center gap-2">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={busyId === admin.id}
                            onClick={() => handleRevoke(admin.id)}
                          >
                            Revoke Sessions
                          </Button>

                          {!isSelf && (
                            <Button
                              type="button"
                              variant={admin.isActive ? 'destructive' : 'secondary'}
                              size="sm"
                              disabled={busyId === admin.id}
                              onClick={() => handleRevoke(admin.id, !admin.isActive)}
                            >
                              {admin.isActive ? 'Disable' : 'Enable'}
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      <Card className="xl:col-span-1">
        <CardHeader>
          <CardTitle>Add New Admin</CardTitle>
          <CardDescription>
            Create an administrator account for HR or operations staff.
          </CardDescription>
        </CardHeader>

        {createFeedback && (
          <div
            className={
              createFeedback.isError
                ? 'mx-6 mb-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-600'
                : 'mx-6 mb-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700'
            }
          >
            {createFeedback.text}
          </div>
        )}

        <CardContent>
          <Form ref={formRef} id="createAdminForm" onSubmit={handleCreate}>
            <FormField>
              <FormLabel htmlFor="name">Full Name</FormLabel>
              <FormInput
                id="name"
                name="name"
                type="text"
                placeholder="Jane Doe"
                required
                minLength={2}
              />
            </FormField>

            <FormField>
              <FormLabel htmlFor="email">Email Address</FormLabel>
              <FormInput
                id="email"
                name="email"
                type="email"
                placeholder="jane@company.com"
                required
              />
            </FormField>

            <FormField>
              <FormLabel htmlFor="password">Initial Password</FormLabel>
              <FormInput
                id="password"
                name="password"
                type="password"
                placeholder="At least 8 characters"
                required
                minLength={8}
                autoComplete="new-password"
              />
            </FormField>

            <FormField>
              <FormLabel htmlFor="role">Role</FormLabel>
              <select
                id="role"
                name="role"
                defaultValue="ADMIN"
                className="h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
              >
                <option value="ADMIN">ADMIN (Standard Operations)</option>
                <option value="SUPER_ADMIN">SUPER_ADMIN (Full Access)</option>
              </select>
            </FormField>
          </Form>
        </CardContent>

        <CardFooter>
          <Button type="submit" form="createAdminForm" disabled={creating} className="w-full">
            {creating ? 'Creating...' : 'Create Admin'}
          </Button>
        </CardFooter>
      </Card>
    </div>
  );
}

