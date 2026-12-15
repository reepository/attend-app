import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

export function Form({ className, ...props }: ComponentProps<'form'>) {
  return <form className={cn('space-y-5', className)} {...props} />;
}

export function FormField({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="form-field"
      className={cn('group flex flex-col gap-2', className)}
      {...props}
    />
  );
}

export function FormLabel({ className, ...props }: ComponentProps<'label'>) {
  return <label className={cn('block text-foreground text-sm', className)} {...props} />;
}

export function FormInput({ className, ...props }: ComponentProps<'input'>) {
  return (
    <input
      className={cn(
        'bg-input border border-input text-sm text-foreground h-9 rounded-lg px-3',
        className
      )}
      {...props}
    />
  );
}

export function FormFieldError({ className, ...props }: ComponentProps<'p'>) {
  return (
    <p className={cn('empty:hidden text-sm text-destructive', className)} {...props} />
  );
}

export function FormFieldDescription({ className, ...props }: ComponentProps<'p'>) {
  return <p className={cn('text-muted-foreground text-sm', className)} {...props} />;
}
