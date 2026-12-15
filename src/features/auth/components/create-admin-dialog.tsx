'use client';

import { useRef, useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { AlertCircle, UserPlus } from 'lucide-react';
import { createAdmin } from '@/features/auth/actions/auth';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

export function CreateAdminDialog() {
  const qc = useQueryClient();
  const formRef = useRef<HTMLFormElement | null>(null);
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen);
    if (!nextOpen) {
      setErrorMessage(null);
      formRef.current?.reset();
    }
  };

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setPending(true);
    setErrorMessage(null);

    const fd = new FormData(e.currentTarget);
    const { data, error } = await createAdmin(fd);
    setPending(false);

    if (error || !data) {
      setErrorMessage(error?.message ?? 'Failed to create admin.');
      return;
    }

    formRef.current?.reset();
    setOpen(false);
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['admins-directory'] }),
      qc.invalidateQueries({ queryKey: ['admins-stats'] }),
    ]);
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger render={<Button size="sm" />}>
        <UserPlus className="size-4" />
        <span>Add admin</span>
      </DialogTrigger>

      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Add new admin</DialogTitle>
          <DialogDescription>
            Create an administrator account for HR or operations staff.
          </DialogDescription>
        </DialogHeader>

        {errorMessage && (
          <Alert variant="destructive">
            <AlertCircle />
            <AlertTitle>Unable to create admin</AlertTitle>
            <AlertDescription>{errorMessage}</AlertDescription>
          </Alert>
        )}

        <form ref={formRef} id="createAdminForm" onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="admin-name">Full name</Label>
            <Input
              id="admin-name"
              name="name"
              type="text"
              placeholder="Jane Doe"
              required
              minLength={2}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="admin-email">Email address</Label>
            <Input
              id="admin-email"
              name="email"
              type="email"
              placeholder="jane@company.com"
              required
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="admin-password">Initial password</Label>
            <Input
              id="admin-password"
              name="password"
              type="password"
              placeholder="At least 8 characters"
              required
              minLength={8}
              autoComplete="new-password"
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="admin-role">Role</Label>
            <select
              id="admin-role"
              name="role"
              defaultValue="ADMIN"
              className="h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
            >
              <option value="ADMIN">ADMIN (Standard Operations)</option>
              <option value="SUPER_ADMIN">SUPER_ADMIN (Full Access)</option>
            </select>
          </div>
        </form>

        <DialogFooter>
          <DialogClose render={<Button type="button" variant="outline" disabled={pending} />}>
            Cancel
          </DialogClose>
          <Button type="submit" form="createAdminForm" disabled={pending}>
            {pending ? 'Creating...' : 'Create admin'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

