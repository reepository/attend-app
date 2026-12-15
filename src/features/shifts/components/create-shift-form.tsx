'use client';

import { SyntheticEvent, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { createShiftTemplate } from '@/features/shifts/actions/shifts';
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

export function CreateShiftForm() {
  const qc = useQueryClient();
  const formRef = useRef<HTMLFormElement | null>(null);
  const [pending, setPending] = useState(false);
  const [feedback, setFeedback] = useState<{ text: string; isError: boolean } | null>(null);

  const handleSubmit = async (e: SyntheticEvent) => {
    e.preventDefault();
    setPending(true);
    setFeedback(null);

    const formData = new FormData(e.currentTarget as HTMLFormElement);
    const { data, error } = await createShiftTemplate(formData);
    setPending(false);

    if (error || !data) {
      setFeedback({ text: error?.message ?? 'Failed to create shift template.', isError: true });
      return;
    }

    setFeedback({
      text: `Created shift template "${data.shift.name}".`,
      isError: false,
    });
    formRef.current?.reset();
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['shift-templates'] }),
      qc.invalidateQueries({ queryKey: ['shift-stats'] }),
    ]);
  };

  return (
    <div className="w-full max-w-xl mx-auto flex flex-col gap-5">
      {feedback && (
        <div
          className={
            feedback.isError
              ? 'rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/60 dark:text-red-300'
              : 'rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/60 dark:text-emerald-300'
          }
        >
          {feedback.text}
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle>New shift template</CardTitle>
          <CardDescription>
            Create a reusable shift schedule (e.g. Morning, Afternoon, Night).
          </CardDescription>
        </CardHeader>

        <CardContent>
          <Form ref={formRef} id="createShiftForm" onSubmit={handleSubmit}>
            <FormField>
              <FormLabel htmlFor="name">Shift name</FormLabel>
              <FormInput
                id="name"
                name="name"
                type="text"
                placeholder="Afternoon Shift"
                required
                minLength={2}
              />
            </FormField>

            <div className="grid grid-cols-2 gap-3">
              <FormField>
                <FormLabel htmlFor="startTime">Start time</FormLabel>
                <FormInput
                  id="startTime"
                  name="startTime"
                  type="time"
                  defaultValue="08:00"
                  className="scheme-light dark:scheme-dark"
                  required
                />
              </FormField>

              <FormField>
                <FormLabel htmlFor="endTime">End time</FormLabel>
                <FormInput
                  id="endTime"
                  name="endTime"
                  type="time"
                  defaultValue="17:00"
                  className="scheme-light dark:scheme-dark"
                  required
                />
              </FormField>
            </div>

            <FormField>
              <FormLabel htmlFor="graceLateMinutes">Late grace period (minutes)</FormLabel>
              <FormInput
                id="graceLateMinutes"
                name="graceLateMinutes"
                type="number"
                min={0}
                max={120}
                defaultValue="5"
                required
              />
            </FormField>

            <FormField>
              <label className="flex items-center gap-2.5 text-sm text-foreground cursor-pointer pt-1">
                <input
                  id="crossesMidnight"
                  name="crossesMidnight"
                  type="checkbox"
                  value="true"
                  className="size-4 rounded border-input"
                />
                <span>Crosses midnight (ends on the next day)</span>
              </label>
            </FormField>
          </Form>
        </CardContent>

        <CardFooter>
          <Button type="submit" form="createShiftForm" disabled={pending} className="w-full">
            {pending ? 'Creating...' : 'Create shift template'}
          </Button>
        </CardFooter>
      </Card>
    </div>
  );
}
