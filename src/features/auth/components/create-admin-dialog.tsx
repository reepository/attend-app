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
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

const ROLE_OPTIONS: Record<string, string> = {
  ADMIN: 'ADMIN (Standard Operations)',
  SUPER_ADMIN: 'SUPER_ADMIN (Full Access)',
};

export function CreateAdminDialog() {
  const qc = useQueryClient();
  const formRef = useRef<HTMLFormElement | null>(null);
  const [open, setOpen] = useState(false);
  const [role, setRole] = useState('ADMIN');
  const [pending, setPending] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen);
    if (!nextOpen) {
      setErrorMessage(null);
      setRole('ADMIN');
      formRef.current?.reset();
    }
  };

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setPending(true);
    setErrorMessage(null);

    const fd = new FormData(e.currentTarget);
    fd.set('role', role);
    const { data, error } = await createAdmin(fd);
    setPending(false);

    if (error || !data) {
      setErrorMessage(error?.message ?? 'Failed to create admin.');
      return;
    }

    formRef.current?.reset();
    setRole('ADMIN');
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
            <Select
              items={ROLE_OPTIONS}
              value={role}
              onValueChange={(val) => {
                if (val) setRole(val);
              }}
            >
              <SelectTrigger id="admin-role" className="h-9 w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {Object.entries(ROLE_OPTIONS).map(([val, label]) => (
                    <SelectItem key={val} value={val}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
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

