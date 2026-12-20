'use client';

import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { ButtonGroup, ButtonGroupText } from '@/components/ui/button-group';

export interface PeriodNavigatorProps {
  label: string;
  onPrev: () => void;
  onNext: () => void;
  prevLabel?: string;
  nextLabel?: string;
  resetLabel?: string;
  isCurrent?: boolean;
  onReset?: () => void;
  className?: string;
}

export function PeriodNavigator({
  label,
  onPrev,
  onNext,
  prevLabel = 'Previous period',
  nextLabel = 'Next period',
  resetLabel = 'Today',
  isCurrent = false,
  onReset,
  className,
}: PeriodNavigatorProps) {
  return (
    <ButtonGroup className={className}>
      <Button
        type="button"
        variant="outline"
        size="icon"
        onClick={onPrev}
        aria-label={prevLabel}
        title={prevLabel}
      >
        <ChevronLeft className="size-4" />
      </Button>

      <ButtonGroupText
        className={cn(
          'h-8 min-w-40 justify-center border-border bg-background px-3 text-sm font-medium text-foreground tabular-nums dark:border-input dark:bg-input/30'
        )}
      >
        <CalendarDays className="size-4 shrink-0 text-muted-foreground" />
        <span>{label}</span>
      </ButtonGroupText>

      <Button
        type="button"
        variant="outline"
        size="icon"
        onClick={onNext}
        aria-label={nextLabel}
        title={nextLabel}
      >
        <ChevronRight className="size-4" />
      </Button>

      {onReset && (
        <Button type="button" variant="outline" disabled={isCurrent} onClick={onReset}>
          {resetLabel}
        </Button>
      )}
    </ButtonGroup>
  );
}

