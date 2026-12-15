import type { HTMLAttributes, ReactNode } from 'react';
import Link from 'next/link';
import { cn } from '@/lib/utils';
import { buttonVariants } from './button';

export function Tabs({ className, ...props }: HTMLAttributes<HTMLElement>) {
  return (
    <nav
      aria-label="Tabs"
      className={cn(
        'inline-flex items-center gap-1 rounded-xl border border-border bg-muted/60 p-1 w-max',
        className
      )}
      {...props}
    />
  );
}

export function TabItem({
  href,
  active = false,
  className,
  children,
}: {
  href: string;
  active?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const tabClass = cn(
    buttonVariants({
      variant: active ? 'primary' : 'ghost',
      size: 'sm',
      radius: 'md',
    }),
    !active && 'text-muted-foreground hover:text-foreground',
    className
  );

  return (
    <Link href={href} aria-current={active ? 'page' : undefined} className={tabClass}>
      {children}
    </Link>
  );
}

