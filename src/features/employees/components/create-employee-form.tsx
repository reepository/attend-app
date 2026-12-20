'use client';

import { useRef, useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { AlertCircle, UserPlus } from 'lucide-react';
import { createEmployee } from '@/features/employees/actions/employees';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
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

export function CreateEmployeeForm() {
  const qc = useQueryClient();
  const formRef = useRef<HTMLFormElement | null>(null);
  const [open, setOpen] = useState(false);
  const [allowOffsite, setAllowOffsite] = useState(false);
  const [pending, setPending] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen);
    if (!nextOpen) {
      setErrorMessage(null);
      setAllowOffsite(false);
      formRef.current?.reset();
    }
  };

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setPending(true);
    setErrorMessage(null);

    const formData = new FormData(e.currentTarget);
    if (allowOffsite) {
      formData.set('allowOffsite', 'true');
    } else {
      formData.delete('allowOffsite');
    }

    const { data, error } = await createEmployee(formData);
    setPending(false);

    if (error || !data) {
      setErrorMessage(error?.message ?? 'Failed to create employee.');
      return;
    }

    formRef.current?.reset();
    setAllowOffsite(false);
    setOpen(false);
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['employees-directory'] }),
      qc.invalidateQueries({ queryKey: ['employee-stats'] }),
      qc.invalidateQueries({ queryKey: ['dashboard-stats'] }),
    ]);
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger render={<Button size="sm" />}>
        <UserPlus className="size-4" />
        <span>Add employee</span>
      </DialogTrigger>

      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Add new employee</DialogTitle>
          <DialogDescription>
            Register an employee and generate their personal check-in link.
          </DialogDescription>
        </DialogHeader>

        {errorMessage && (
          <Alert variant="destructive">
            <AlertCircle />
            <AlertTitle>Unable to add employee</AlertTitle>
            <AlertDescription>{errorMessage}</AlertDescription>
          </Alert>
        )}

        <form ref={formRef} id="createEmployeeForm" onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="employeeCode">Employee code</Label>
            <Input
              id="employeeCode"
              name="employeeCode"
              type="text"
              placeholder="EMP-001"
              required
              minLength={2}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="name">Full name</Label>
            <Input
              id="name"
              name="name"
              type="text"
              placeholder="Budi Santoso"
              required
              minLength={2}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="department">Department / Team (optional)</Label>
            <Input
              id="department"
              name="department"
              type="text"
              placeholder="e.g. Engineering, Operations, Finance"
              maxLength={60}
            />
          </div>

          <label
            htmlFor="allowOffsite"
            className="flex items-start gap-2.5 pt-1 text-sm text-foreground cursor-pointer select-none"
          >
            <Checkbox
              id="allowOffsite"
              checked={allowOffsite}
              onCheckedChange={(checked) => setAllowOffsite(checked === true)}
              className="mt-0.5"
            />
            <span className="flex flex-col gap-0.5">
              <span>Default to offsite / remote check-in</span>
              <span className="text-xs text-muted-foreground">
                Exempt from office geofence by default. Can be overridden per shift.
              </span>
            </span>
          </label>
        </form>

        <DialogFooter>
          <DialogClose render={<Button type="button" variant="outline" disabled={pending} />}>
            Cancel
          </DialogClose>
          <Button type="submit" form="createEmployeeForm" disabled={pending}>
            {pending ? 'Creating...' : 'Create employee'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
