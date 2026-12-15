import type { HTMLAttributes } from 'react';
import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import { cn } from '@/lib/utils';

export type AlertVariant = 'error' | 'warning' | 'success';

export interface AlertProps extends HTMLAttributes<HTMLDivElement> {
  variant?: AlertVariant;
}

export const alertVariants: Record<AlertVariant, string> = {
  error: 'bg-destructive/30 border-destructive/40 text-destructive',
  warning: 'bg-amber-500/20 border-amber-500/40 text-amber-700 dark:text-amber-400',
  success: 'bg-emerald-500/20 border-emerald-500/40 text-emerald-700 dark:text-emerald-400',
};

export function Alert({
  variant = 'error',
  className,
  children,
  ...props
}: AlertProps) {
  const Icon = variant === 'success' ? CheckCircle2 : AlertTriangle;

  return (
    <div
      role="alert"
      className={cn(
        'p-4 rounded-lg border text-sm flex gap-3',
        alertVariants[variant],
        className
      )}
      {...props}
    >
      <Icon className="size-4 stroke-[2.5px] shrink-0 mt-0.5" />
      <div>{children}</div>
    </div>
  );
}
