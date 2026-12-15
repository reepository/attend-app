'use client';

import { useRef, useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { createEmployee } from '@/features/employees/actions/employees';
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

export function CreateEmployeeForm() {
  const qc = useQueryClient();
  const formRef = useRef<HTMLFormElement | null>(null);
  const [pending, setPending] = useState(false);
  const [feedback, setFeedback] = useState<{ text: string; isError: boolean } | null>(null);

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setPending(true);
    setFeedback(null);

    const formData = new FormData(e.currentTarget);
    const { data, error } = await createEmployee(formData);
    setPending(false);

    if (error || !data) {
      setFeedback({ text: error?.message ?? 'Failed to create employee.', isError: true });
      return;
    }

    setFeedback({
      text: `Added ${data.employee.name} (${data.employee.employeeCode}).`,
      isError: false,
    });
    formRef.current?.reset();
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['employees-directory'] }),
      qc.invalidateQueries({ queryKey: ['dashboard-stats'] }),
    ]);
  };

  return (
    <Card className="w-full max-w-xs shrink-0">
      <CardHeader>
        <CardTitle>Add new employee</CardTitle>
        <CardDescription>
          Register an employee and generate their personal check-in link.
        </CardDescription>
      </CardHeader>

      {feedback && (
        <div
          className={
            feedback.isError
              ? 'mx-6 mb-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-600'
              : 'mx-6 mb-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700'
          }
        >
          {feedback.text}
        </div>
      )}

      <CardContent>
        <Form ref={formRef} id="createEmployeeForm" onSubmit={handleSubmit}>
          <FormField>
            <FormLabel htmlFor="employeeCode">Employee code</FormLabel>
            <FormInput
              id="employeeCode"
              name="employeeCode"
              type="text"
              placeholder="EMP-001"
              required
              minLength={2}
            />
          </FormField>

          <FormField>
            <FormLabel htmlFor="name">Full name</FormLabel>
            <FormInput
              id="name"
              name="name"
              type="text"
              placeholder="Budi Santoso"
              required
              minLength={2}
            />
          </FormField>

          <FormField>
            <label className="flex items-center gap-2.5 text-sm text-foreground cursor-pointer pt-1">
              <input
                id="allowOffsite"
                name="allowOffsite"
                type="checkbox"
                value="true"
                className="size-4 rounded border-input"
              />
              <span>Allow offsite check-in (exempt from office geofence)</span>
            </label>
          </FormField>
        </Form>
      </CardContent>

      <CardFooter>
        <Button type="submit" form="createEmployeeForm" disabled={pending} className="w-full">
          {pending ? 'Creating...' : 'Create employee'}
        </Button>
      </CardFooter>
    </Card>
  );
}

