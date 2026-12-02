import type { HTMLAttributes } from 'react';
import { cn } from '@/lib/utils';

export function Badge({ className, children, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        'inline-flex items-center gap-3 px-3 py-1 rounded-lg bg-accent text-accent-foreground text-sm',
        className
      )}
      {...props}
    >
      {children}
    </div>
  );
}
