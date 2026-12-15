'use client';

import { useRef, useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { AlertCircle, Plus } from 'lucide-react';
import { createShiftTemplate } from '@/features/shifts/actions/shifts';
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

export function CreateShiftDialog() {
  const qc = useQueryClient();
  const formRef = useRef<HTMLFormElement | null>(null);
  const [open, setOpen] = useState(false);
  const [crossesMidnight, setCrossesMidnight] = useState(false);
  const [pending, setPending] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen);
    if (!nextOpen) {
      setErrorMessage(null);
      setCrossesMidnight(false);
      formRef.current?.reset();
    }
  };

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setPending(true);
    setErrorMessage(null);

    const formData = new FormData(e.currentTarget);
    if (crossesMidnight) {
      formData.set('crossesMidnight', 'true');
    } else {
      formData.delete('crossesMidnight');
    }

    const { data, error } = await createShiftTemplate(formData);
    setPending(false);

    if (error || !data) {
      setErrorMessage(error?.message ?? 'Failed to create shift template.');
      return;
    }

    formRef.current?.reset();
    setCrossesMidnight(false);
    setOpen(false);
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['shift-templates'] }),
      qc.invalidateQueries({ queryKey: ['shift-stats'] }),
    ]);
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger render={<Button size="sm" />}>
        <Plus className="size-4" />
        <span>New shift template</span>
      </DialogTrigger>

      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>New shift template</DialogTitle>
          <DialogDescription>
            Create a reusable shift schedule (e.g. Morning, Afternoon, Night).
          </DialogDescription>
        </DialogHeader>

        {errorMessage && (
          <Alert variant="destructive">
            <AlertCircle />
            <AlertTitle>Unable to create template</AlertTitle>
            <AlertDescription>{errorMessage}</AlertDescription>
          </Alert>
        )}

        <form
          ref={formRef}
          id="createShiftDialogForm"
          onSubmit={handleSubmit}
          className="space-y-4"
        >
          <div className="space-y-2">
            <Label htmlFor="dialog-shift-name">Shift name</Label>
            <Input
              id="dialog-shift-name"
              name="name"
              type="text"
              placeholder="Afternoon Shift"
              required
              minLength={2}
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <Label htmlFor="dialog-startTime">Start time</Label>
              <Input
                id="dialog-startTime"
                name="startTime"
                type="time"
                defaultValue="08:00"
                className="scheme-light dark:scheme-dark"
                required
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="dialog-endTime">End time</Label>
              <Input
                id="dialog-endTime"
                name="endTime"
                type="time"
                defaultValue="17:00"
                className="scheme-light dark:scheme-dark"
                required
              />
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="dialog-graceLateMinutes">Late grace period (minutes)</Label>
            <Input
              id="dialog-graceLateMinutes"
              name="graceLateMinutes"
              type="number"
              min={0}
              max={120}
              defaultValue="5"
              required
            />
          </div>

          <label
            htmlFor="dialog-crossesMidnight"
            className="flex items-start gap-2.5 pt-1 text-sm text-foreground cursor-pointer select-none"
          >
            <Checkbox
              id="dialog-crossesMidnight"
              checked={crossesMidnight}
              onCheckedChange={(checked) => setCrossesMidnight(checked === true)}
              className="mt-0.5"
            />
            <span>Crosses midnight (ends on the next day)</span>
          </label>
        </form>

        <DialogFooter>
          <DialogClose render={<Button type="button" variant="outline" disabled={pending} />}>
            Cancel
          </DialogClose>
          <Button type="submit" form="createShiftDialogForm" disabled={pending}>
            {pending ? 'Creating...' : 'Create shift template'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
