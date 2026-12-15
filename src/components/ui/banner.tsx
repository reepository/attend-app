'use client';

import * as React from 'react';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';

export interface BannerProps extends React.ComponentProps<typeof Alert> {
  onClose?: () => void;
  closeLabel?: string;
}

function Banner({
  className,
  children,
  onClose,
  closeLabel = 'Dismiss banner',
  ...props
}: BannerProps) {
  return (
    <Alert className={cn('[&>svg]:size-4', onClose && 'pr-9', className)} {...props}>
      {children}
      {onClose && (
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label={closeLabel}
          onClick={onClose}
          className="absolute top-1.5 right-1.5 text-current opacity-70 hover:opacity-100"
        >
          <X className="size-4" />
        </Button>
      )}
    </Alert>
  );
}

export { Banner, AlertTitle as BannerTitle, AlertDescription as BannerDescription };

