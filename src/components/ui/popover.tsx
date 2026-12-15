'use client';

import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type HTMLAttributes,
  type ReactNode,
} from 'react';
import { cn } from '@/lib/utils';
import { Button, type ButtonProps } from './button';

interface PopoverContextValue {
  open: boolean;
  setOpen: (next: boolean | ((prev: boolean) => boolean)) => void;
}

const PopoverContext = createContext<PopoverContextValue | null>(null);

function usePopoverContext() {
  const ctx = useContext(PopoverContext);
  if (!ctx) {
    throw new Error('Popover subcomponents must be used inside <Popover>');
  }
  return ctx;
}

export interface PopoverProps {
  children: ReactNode;
  className?: string;
}

function PopoverRoot({ children, className }: PopoverProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;

    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  return (
    <PopoverContext.Provider value={{ open, setOpen }}>
      <div ref={containerRef} className={cn('relative inline-block', className)}>
        {children}
      </div>
    </PopoverContext.Provider>
  );
}

export function PopoverTrigger({ onClick, ...props }: ButtonProps) {
  const { open, setOpen } = usePopoverContext();

  return (
    <Button
      aria-expanded={open}
      onClick={(e) => {
        setOpen((prev) => !prev);
        onClick?.(e);
      }}
      {...props}
    />
  );
}

export interface PopoverContentProps extends HTMLAttributes<HTMLDivElement> {
  align?: 'start' | 'end';
}

export function PopoverContent({
  align = 'end',
  className,
  children,
  ...props
}: PopoverContentProps) {
  const { open } = usePopoverContext();
  if (!open) return null;

  return (
    <div
      className={cn(
        'absolute z-30 mt-1.5 rounded-lg border border-border bg-card p-1.5 text-card-foreground shadow-lg',
        align === 'end' ? 'right-0' : 'left-0',
        className
      )}
      {...props}
    >
      {children}
    </div>
  );
}

export const Popover = Object.assign(PopoverRoot, {
  Trigger: PopoverTrigger,
  Content: PopoverContent,
});

